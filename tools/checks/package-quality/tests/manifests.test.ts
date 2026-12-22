import { expect, test } from 'bun:test'

import { checkManifests } from '#package-quality/manifests'

import { inScratchFolder } from '@kalka/package-artifacts-tools/scratch'

const repository = (...packages: object[]) => ({
  'package.json': {
    name: 'fixture',
    version: '2.0.0',
    workspaces: packages.map((_manifest, index) => `packages/${index}`)
  },
  ...Object.fromEntries(
    packages.map((manifest, index) => [
      `packages/${index}/package.json`,
      { name: `fixture-${index}`, version: '2.0.0', files: ['dist'], ...manifest }
    ])
  )
})

test('sound packages of one version pass', async () => {
  await inScratchFolder(repository({}, { main: './dist/index.js' }), async (root) => {
    await checkManifests(root)
  })
})

test('every problem of every package is reported', async () => {
  const packages = repository({ version: '1.0.0' }, { main: './lib/index.js' })
  await inScratchFolder(packages, async (root) => {
    await expect(checkManifests(root)).rejects.toThrow(
      'fixture-0: version 1.0.0 must match 2.0.0\n' +
        'fixture-1: main target is excluded by files (./lib/index.js)'
    )
  })
})

test('a repository without public packages is a mistake', async () => {
  await inScratchFolder(repository({ private: true }), async (root) => {
    await expect(checkManifests(root)).rejects.toThrow('no public packages discovered')
  })
})
