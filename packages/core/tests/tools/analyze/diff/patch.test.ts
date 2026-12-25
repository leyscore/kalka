import { expect, test } from 'bun:test'

import type { TreeEdit } from '#core/tools/analyze/diff/edits'
import { parsePatch, printPatch } from '#core/tools/analyze/diff/patch'

const EDITS: TreeEdit[] = [
  { kind: 'update', path: '/Menu', id: '4:1', removed: ['gap={8}'], added: ['gap={12}', 'wrap'] },
  { kind: 'move', path: '/Menu/Logo', id: '4:2', index: 1 },
  // Names that end like a header: the last ending on the line is the real one.
  { kind: 'remove', path: '/Menu/Link #7:7 removed', id: '4:3' },
  {
    kind: 'update',
    path: '/Menu/Tab added to #7:7 at 2',
    id: '4:4',
    removed: ['w={1}'],
    added: []
  },
  {
    kind: 'add',
    path: '/Menu/Help',
    parentId: '4:1',
    index: 2,
    jsx: '<Frame name="Help">\n  <Text>?</Text>\n</Frame>'
  }
]

test('a printed patch reads back as the same edits, whatever its line breaks', () => {
  const patch = printPatch(EDITS)
  expect(parsePatch(patch)).toEqual(EDITS)
  expect(parsePatch(`${patch.replaceAll('\n', '\r\n')}\r\n`)).toEqual(EDITS)
})

test.each([
  ['+w={2}', 'Line 1: unexpected line: +w={2}'],
  ['@@ /Menu #4:1 removed\n\n+w={2}', 'Line 3: unexpected line: +w={2}'],
  ['@@ /Menu', 'Line 1: unrecognized hunk header: @@ /Menu']
])('names the line it cannot read in %j', (patch, message) => {
  expect(() => parsePatch(patch)).toThrow(message)
})
