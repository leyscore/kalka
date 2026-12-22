import { expect, test } from 'bun:test'
import path from 'node:path'

import { inScratchFolder } from '#package-artifacts/scratch'
import {
  readSoundTarballs,
  readTarball,
  tarballProblems,
  tarballsIn
} from '#package-artifacts/tarball'
import { createTarGzip } from 'nanotar'

const manifest = {
  name: '@fixture/library',
  version: '1.0.0',
  bin: './cli.js',
  exports: { '.': { bun: './src/index.ts', import: './dist/index.js' }, './*': './dist/*.js' }
}

async function archive(files: Record<string, string>): Promise<Uint8Array> {
  return createTarGzip(Object.entries(files).map(([name, data]) => ({ name, data })))
}

test('an archive must hold every file that its manifest promises', async () => {
  const partial = { 'package/package.json': JSON.stringify(manifest), 'package/dist/index.js': '' }
  const files = {
    'b-partial.tgz': await archive(partial),
    'a-whole.tgz': await archive({ ...partial, 'package/src/index.ts': '', 'package/cli.js': '' }),
    'notes.txt': ''
  }
  await inScratchFolder(files, async (folder) => {
    const [whole = '', missing = ''] = await tarballsIn(folder)
    expect([whole, missing].map((file) => path.basename(file))).toEqual([
      'a-whole.tgz',
      'b-partial.tgz'
    ])

    const [sound] = await readSoundTarballs([whole])
    expect(sound?.manifest).toEqual(manifest)
    expect([...(sound?.contents ?? [])].sort().join(' ')).toBe(
      'cli.js dist/index.js package.json src/index.ts'
    )

    const packageName = '@fixture/library'
    expect(tarballProblems(await readTarball(missing))).toEqual([
      { packageName, field: 'bin', message: 'target is missing (./cli.js)' },
      { packageName, field: 'exports["."].bun', message: 'target is missing (./src/index.ts)' }
    ])
    await expect(readSoundTarballs([whole, missing])).rejects.toThrow(
      '@fixture/library: exports["."].bun target is missing (./src/index.ts)'
    )
  })
})

test('patterns and climbing paths only match packed files', async () => {
  const exports = { './*': './dist/*.css', './up': '../outside.js' }
  const files = {
    'odd.tgz': await archive({
      'package/package.json': JSON.stringify({ ...manifest, bin: undefined, exports }),
      'package/dist/indexXcss': '',
      'outside.js': ''
    })
  }
  await inScratchFolder(files, async (folder) => {
    const problems = tarballProblems(await readTarball(path.join(folder, 'odd.tgz')))
    expect(problems.map(({ field }) => field)).toEqual(['exports["./*"]', 'exports["./up"]'])
  })
})

test('an archive without a manifest is not a package', async () => {
  await inScratchFolder({ 'x.tgz': await archive({ 'package/a.js': '' }) }, async (folder) => {
    await expect(readTarball(path.join(folder, 'x.tgz'))).rejects.toThrow(
      'package/package.json is missing'
    )
  })
})
