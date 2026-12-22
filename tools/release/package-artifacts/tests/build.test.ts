import { expect, test } from 'bun:test'
import path from 'node:path'

import { buildPublicPackages } from '#package-artifacts/build'
import { inScratchFolder } from '#package-artifacts/scratch'

/** Builds by adding the package's name to `built.txt`, after `check` passed. */
function fixture(name: string, needs: string[] = [], check = 'true') {
  return {
    name,
    version: '1.0.0',
    dependencies: Object.fromEntries(needs.map((need) => [need, 'workspace:*'])),
    scripts: { build: `${check} && echo ${name} >> ../../built.txt` }
  }
}

const workspaces = ['packages/app', 'packages/library', 'packages/data']

test('packages build after their dependencies', async () => {
  const files = {
    'package.json': { workspaces },
    'packages/app/package.json': fixture('app', ['library', 'data']),
    'packages/library/package.json': fixture('library', ['data']),
    'packages/data/package.json': { name: 'data', version: '1.0.0' }
  }
  await inScratchFolder(files, async (root) => {
    const built = await buildPublicPackages(root, { quiet: true })
    expect(built.map(({ directory }) => directory)).toEqual(workspaces.toReversed())
    expect(await Bun.file(path.join(root, 'built.txt')).text()).toBe('library\napp\n')
  })
})

test('a failed build waits for its neighbors and stops the packages after them', async () => {
  const files = {
    'package.json': { workspaces },
    'packages/app/package.json': fixture('app', ['library', 'data']),
    'packages/library/package.json': fixture('library', [], 'false'),
    'packages/data/package.json': fixture('data', [], 'sleep 0.2')
  }
  await inScratchFolder(files, async (root) => {
    await expect(buildPublicPackages(root, { quiet: true })).rejects.toThrow(
      'Building library failed: bun run build failed: exit code 1'
    )
    expect(await Bun.file(path.join(root, 'built.txt')).text()).toBe('data\n')
  })
})
