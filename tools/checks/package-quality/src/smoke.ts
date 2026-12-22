import { mkdir } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import path from 'node:path'

import { packedArchive, publicPackages, run, settleAll } from '@kalka/package-artifacts-tools'
import { inScratchFolder } from '@kalka/package-artifacts-tools/scratch'
import { readSoundTarballs } from '@kalka/package-artifacts-tools/tarball'

import { verifyArchives } from './consumer/verify.ts'
import { checkGuards } from './guards.ts'
import { timed } from './timing.ts'

/** Packs the package in `folder` into `destination` and returns the path of the archive. */
type Pack = (folder: string, destination: string) => Promise<string>

const PACK_TIMEOUT_MS = 60_000

export const packWithNpm: Pack = async (folder, destination) => {
  const answer = await run(
    ['npm', 'pack', '--json', '--ignore-scripts', '--pack-destination', destination],
    { cwd: folder, timeoutMs: PACK_TIMEOUT_MS }
  )
  return path.join(destination, packedArchive(answer.stdout).filename)
}

const packWithBun: Pack = async (folder, destination) => {
  const { stdout } = await run(
    ['bun', 'pm', 'pack', '--ignore-scripts', '--quiet', '--destination', destination],
    { cwd: folder, timeoutMs: PACK_TIMEOUT_MS }
  )
  const archive = stdout
    .split('\n')
    .map((line) => line.trim())
    .findLast((line) => line.endsWith('.tgz'))
  if (!archive) throw new Error(`Bun did not say which archive it wrote for ${folder}`)
  return path.resolve(destination, archive)
}

async function packAll(root: string, destination: string, pack: Pack): Promise<string[]> {
  await mkdir(destination, { recursive: true })
  const archives = await settleAll(
    await publicPackages(root),
    ({ directory }) => pack(path.join(root, directory), destination),
    { limit: availableParallelism() }
  )
  await readSoundTarballs(archives)
  return archives
}

/**
 * Packs the built packages and uses them as a new project would. npm leaves `workspace:` ranges
 * in what it packs, so its archives are only inspected; Bun's, which have real ranges, are
 * installed.
 */
export async function smokeTest(root: string): Promise<void> {
  await inScratchFolder({}, async (folder) => {
    // The same checks must first fail on broken packages: only then does their silence count.
    await timed('packaging guards', () => checkGuards(packWithNpm))
    await timed('npm packing', () => packAll(root, path.join(folder, 'npm'), packWithNpm))
    const archives = await timed('Bun packing', () =>
      packAll(root, path.join(folder, 'bun'), packWithBun)
    )
    await verifyArchives(root, archives)
  })
}
