import { expect, test } from 'bun:test'
import path from 'node:path'

import {
  REFERENCES,
  staleMessage,
  staleReferences,
  writeReferences
} from '#authoring-reference/artifacts'

import { inScratchFolder } from '@kalka/package-artifacts-tools/scratch'

const FILES = [...REFERENCES.keys()]

test('an empty checkout misses every reference, and writing them settles it', async () => {
  await inScratchFolder({}, async (root) => {
    expect(await staleReferences(root)).toEqual(FILES)
    await writeReferences(root)
    expect(await staleReferences(root)).toEqual([])
  })
})

test('an edited reference is reported and left as it is', async () => {
  await inScratchFolder({}, async (root) => {
    await writeReferences(root)
    const edited = path.join(root, FILES[1])
    await Bun.write(edited, 'outdated')
    expect(await staleReferences(root)).toEqual([FILES[1]])
    expect(await Bun.file(edited).text()).toBe('outdated')
  })
})

test('the message lists the stale files and the command that writes them', () => {
  expect(staleMessage([])).toBeNull()
  expect(staleMessage(['a.md', 'b.md'])).toBe(
    'Stale authoring references:\na.md\nb.md\nRun bun run generate:authoring-reference.'
  )
})
