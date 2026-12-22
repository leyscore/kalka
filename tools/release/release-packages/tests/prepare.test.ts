import { expect, test } from 'bun:test'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

import { preparePackages } from '#release/prepare'
import { packPackages } from '#release/publish'
import { createTarGzip } from 'nanotar'

import { inScratchFolder } from '@kalka/package-artifacts-tools/scratch'
import { readTarball } from '@kalka/package-artifacts-tools/tarball'

const library = {
  name: '@fixture/library',
  version: '1.0.0',
  files: ['dist'],
  exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } }
}

function repository({ license = 'root license', ...manifest }: Record<string, unknown> = {}) {
  return {
    'package.json': { name: 'fixture', version: '1.0.0', workspaces: ['packages/library'] },
    ...(license ? { LICENSE: license } : {}),
    'packages/library/package.json': { ...library, scripts: { build: 'true' }, ...manifest },
    'packages/library/README.md': '# Library',
    'packages/library/dist/index.js': 'export {}',
    'packages/library/dist/index.d.ts': 'export {}',
    'packages/library/tests/index.test.ts': 'not shipped'
  }
}

const SHIPPED = ['README.md', 'dist/index.d.ts', 'dist/index.js', 'package.json']

async function filesUnder(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true })
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)))
    .sort()
}

/** Packs as npm does, without starting it. */
async function pack(folder: string, destination: string): Promise<string> {
  const files = (await filesUnder(folder)).map(async (name) => ({
    name: `package/${name}`,
    data: new Uint8Array(await readFile(path.join(folder, name)))
  }))
  await Bun.write(
    path.join(destination, 'library.tgz'),
    await createTarGzip(await Promise.all(files))
  )
  return 'library.tgz'
}

// npm can take longer than Bun's default timeout to start on a cold machine.
test('packages are laid out as npm ships them', async () => {
  await inScratchFolder(repository(), async (root) => {
    await preparePackages(root)
    const prepared = path.join(root, '.publish/library')
    expect(await filesUnder(prepared)).toEqual(['LICENSE', ...SHIPPED])
    expect(await Bun.file(path.join(prepared, 'LICENSE')).text()).toBe('root license')
    expect(await Bun.file(path.join(prepared, 'package.json')).json()).toEqual(library)
  })
}, 30_000)

test('a package keeps its own license', async () => {
  const files = { ...repository(), 'packages/library/LICENSE': 'own license' }
  await inScratchFolder(files, async (root) => {
    await preparePackages(root, async () => ['LICENSE', ...SHIPPED])
    expect(await Bun.file(path.join(root, '.publish/library/LICENSE')).text()).toBe('own license')
  })
})

test('prepared packages become archives', async () => {
  await inScratchFolder(repository(), async (root) => {
    await preparePackages(root, async () => SHIPPED)
    await packPackages(root, pack)
    const { contents } = await readTarball(path.join(root, '.npm-packages/library.tgz'))
    expect([...contents].sort()).toEqual(['LICENSE', ...SHIPPED])
  })
})

test('an archive without a promised file is refused', async () => {
  await inScratchFolder(repository(), async (root) => {
    await preparePackages(root, async () => ['dist/index.js', 'package.json'])
    await expect(packPackages(root, pack)).rejects.toThrow(
      'exports["."].types target is missing (./dist/index.d.ts)'
    )
  })
})

test.each([
  ['a package without a license', { license: '' }, 'no LICENSE in the package'],
  ['versions that differ', { version: '1.0.1' }, 'versions must be aligned'],
  ['no public package', { private: true }, 'No public packages discovered']
])('refuses %s', async (_case, changes, message) => {
  await inScratchFolder(repository(changes), async (root) => {
    await expect(preparePackages(root, async () => SHIPPED)).rejects.toThrow(message)
  })
})
