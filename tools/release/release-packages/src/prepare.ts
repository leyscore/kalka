import { existsSync } from 'node:fs'
import { cp, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'

import {
  packedArchive,
  publicPackages,
  readManifest,
  run,
  type WorkspacePackage
} from '@kalka/package-artifacts-tools'

import { publishedManifest } from './manifest.ts'

const LICENSE = 'LICENSE'

/** Lists the files that npm would pack from a package folder, relative to it. */
export type ListPackedFiles = (folder: string) => Promise<string[]>

const askNpm: ListPackedFiles = async (folder) => {
  const answer = await run(['npm', 'pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: folder,
    timeoutMs: 60_000
  })
  return packedArchive(answer.stdout).files
}

/** Where the packages of the repository at `root` are prepared, and where they are packed. */
export function releaseFolders(root: string): { prepared: string; archives: string } {
  return { prepared: path.join(root, '.publish'), archives: path.join(root, '.npm-packages') }
}

export function preparedFolder(root: string, { directory }: WorkspacePackage): string {
  return path.join(releaseFolders(root).prepared, path.basename(directory))
}

/** The folder whose license applies to a package: its own, or the repository's. */
function licensedFolder(root: string, directory: string): string {
  const folder = [path.join(root, directory), root].find((it) => existsSync(path.join(it, LICENSE)))
  if (!folder) throw new Error(`${directory}: no LICENSE in the package or the repository root`)
  return folder
}

/** Lays out every public package in `.publish/` as npm will ship it. */
export async function preparePackages(
  root: string,
  listFiles: ListPackedFiles = askNpm
): Promise<void> {
  const packages = await publicPackages(root)
  if (packages.length === 0) throw new Error('No public packages discovered')
  const { version } = await readManifest(path.join(root, 'package.json'))
  if (packages.some(({ manifest }) => manifest.version !== version))
    throw new Error('Public package versions must be aligned before release preparation')

  await rm(releaseFolders(root).prepared, { recursive: true, force: true })
  for (const pkg of packages) {
    const source = path.join(root, pkg.directory)
    const target = preparedFolder(root, pkg)
    const license = path.join(licensedFolder(root, pkg.directory), LICENSE)
    const manifest = publishedManifest(pkg.manifest, version)

    await mkdir(target, { recursive: true })
    for (const file of await listFiles(source))
      await cp(path.join(source, file), path.join(target, file))
    await cp(license, path.join(target, LICENSE))
    await Bun.write(path.join(target, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)
    console.log(`Prepared ${target}`)
  }
}
