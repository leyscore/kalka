import { expect, test } from 'bun:test'
import path from 'node:path'

import { resolveWorkspaceRoot } from '@kalka/package-artifacts-tools'

import { groupFolders, isHeavy, LARGE_FIXTURES, unitTests } from '../src/shards.ts'

const root = await resolveWorkspaceRoot(import.meta.dir)
const all = await unitTests('all')

test('every unit test has one group', async () => {
  const homes = ['tests/app', 'tests/integration', 'tests/engine', 'electron/tests']
  const found = await Promise.all(
    [...homes, 'extension/tests', 'packages/*/tests'].map((home) =>
      Array.fromAsync(new Bun.Glob(`${home}/**/*.test.ts`).scan({ cwd: root }))
    )
  )
  // The harness runs its tests with its own command.
  const written = found.flat().filter((file) => !file.startsWith('packages/harness/'))
  const folders = groupFolders('all')
  const misplaced = written.filter(
    (file) => folders.filter((folder) => file.startsWith(`${folder}/`)).length !== 1
  )

  expect(misplaced).toEqual([])
  expect([...all.light, ...all.heavy].sort()).toEqual(written.sort())
})

test.each([
  'core',
  'scene-graph',
  'vue',
  'fig',
  'kiwi',
  'dom-css',
  'design-jsx',
  'emit',
  'pen',
  'cli',
  'mcp'
])('the home of %s has a group', (owner) => {
  expect(groupFolders('all')).toContain(`packages/${owner}/tests`)
})

test('only what needs a process of its own is heavy', () => {
  expect(all.heavy).toContain('packages/core/tests/io/formats/fig/import/large-files.test.ts')
  expect(all.heavy).toContain('packages/core/tests/io/formats/fig/roundtrip/glyph-blob.test.ts')
  expect(all.light).toContain('packages/dom-css/tests/runtime/headless.test.ts')
  expect(isHeavy('tests/engine/render/canvas/cache.test.ts.snap')).toBe(false)
})

test('no light test reads a large fixture', async () => {
  const sources = await Promise.all(
    all.light.map(async (file) => ({ file, text: await Bun.file(path.join(root, file)).text() }))
  )
  const readers = sources.filter(({ text }) => LARGE_FIXTURES.some((name) => text.includes(name)))
  // A file listed here belongs in HEAVY, where it gets a process and its memory to itself.
  expect(readers.map(({ file }) => file)).toEqual([])
})
