import { mkdir, rm } from 'node:fs/promises'

import {
  CommandError,
  inDependencyOrder,
  isMissingFromRegistry,
  packedArchive,
  publicPackages,
  requirePublishedVersion,
  run,
  type PackageManifest,
  type Run,
  type WorkspacePackage
} from '@kalka/package-artifacts-tools'
import { readSoundTarballs, tarballsIn } from '@kalka/package-artifacts-tools/tarball'
import { verifyArchives } from '@kalka/package-quality-tools/consumer'

import { RELEASE_POLICY } from './policy.ts'
import { preparedFolder, releaseFolders } from './prepare.ts'

/** Answers with the file name of the archive it leaves in `destination`. */
export type Pack = (folder: string, destination: string) => Promise<string>

const packWithNpm: Pack = async (folder, destination) => {
  const answer = await run(['npm', 'pack', '--json', '--pack-destination', destination], {
    cwd: folder,
    timeoutMs: 60_000
  })
  return packedArchive(answer.stdout).filename
}

/** Packs what `preparePackages` laid out into `.npm-packages/`. */
export async function packPackages(root: string, pack: Pack = packWithNpm): Promise<void> {
  const { archives } = releaseFolders(root)
  await rm(archives, { recursive: true, force: true })
  await mkdir(archives, { recursive: true })
  for (const pkg of inDependencyOrder(await publicPackages(root))) {
    const archive = await pack(preparedFolder(root, pkg), archives)
    console.log(`Packed ${pkg.manifest.name}: ${archive}`)
  }
  await readSoundTarballs(await tarballsIn(archives))
}

/** A version of a package, as npm names it. */
export function releaseOf({ name, version }: PackageManifest): string {
  return `${name}@${version}`
}

/** The archives in `folder` by the release they hold. */
async function archivesByRelease(folder: string): Promise<Map<string, string>> {
  const found = new Map<string, string>()
  for (const { file, manifest } of await readSoundTarballs(await tarballsIn(folder))) {
    const release = releaseOf(manifest)
    if (found.has(release)) throw new Error(`Duplicate package artifact for ${release}`)
    found.set(release, file)
  }
  return found
}

async function isOnNpm(manifest: PackageManifest, root: string): Promise<boolean> {
  const { registry } = RELEASE_POLICY
  const view = ['npm', 'view', releaseOf(manifest), 'version', '--json', '--registry', registry]
  try {
    const answer = await run(view, { cwd: root, timeoutMs: 30_000 })
    requirePublishedVersion(answer.stdout, manifest.version)
    return true
  } catch (error) {
    // Anything but a clear "not found" may hide a version that exists.
    if (error instanceof CommandError && isMissingFromRegistry(error.output.stdout)) return false
    throw error
  }
}

/** The steps of a publication, which tests replace to stay away from npm. */
export interface Publication {
  packages: (root: string) => Promise<WorkspacePackage[]>
  isPublished: (manifest: PackageManifest, root: string) => Promise<boolean>
  archives: (folder: string) => Promise<Map<string, string>>
  verify: (root: string, archives: string[]) => Promise<void>
  run: Run
}

const publication: Publication = {
  packages: publicPackages,
  isPublished: isOnNpm,
  archives: archivesByRelease,
  verify: verifyArchives,
  run
}

/** Refuses archives that are not exactly those of this version of the repository. */
function assertComplete(archives: Map<string, string>, all: string[], pending: string[]): void {
  const problems = [
    ...pending
      .filter((release) => !archives.has(release))
      .map((release) => `Missing verified package artifact for ${release}`),
    ...[...archives.keys()]
      .filter((release) => !all.includes(release))
      .map((release) => `Unexpected package artifact for ${release}`)
  ]
  if (problems.length > 0) throw new Error(problems.join('\n'))
}

/** Verifies the archives as consumers use them, then publishes the versions npm does not have. */
export async function publishPackages(
  root: string,
  steps: Publication = publication
): Promise<void> {
  const manifests = inDependencyOrder(await steps.packages(root)).map(({ manifest }) => manifest)
  const published = await Promise.all(manifests.map((it) => steps.isPublished(it, root)))
  const releases = manifests.map(releaseOf)
  const pending = releases.filter((_release, index) => !published[index])

  const archives = await steps.archives(releaseFolders(root).archives)
  assertComplete(archives, releases, pending)
  await steps.verify(root, [...archives.values()])

  const { access, registry } = RELEASE_POLICY
  for (const release of releases) {
    const archive = archives.get(release)
    if (!archive || !pending.includes(release)) {
      console.log(`Skipping ${release}: already published`)
      continue
    }
    await steps.run(
      ['npm', 'publish', archive, '--access', access, '--provenance', '--registry', registry],
      { cwd: root, live: true, timeoutMs: 120_000 }
    )
  }
}
