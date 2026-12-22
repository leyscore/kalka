import { expect, test } from 'bun:test'

import * as Y from 'yjs'

import { claimRoot, openSharedDocument, readRoot } from '@/app/collab/shared-tree/fields'

test('a room has the document of who shared first, once that can be read', () => {
  const { meta } = openSharedDocument(new Y.Doc())
  for (const broken of [undefined, 7, '', ['a']]) {
    meta.set('root', broken)
    expect(readRoot(meta)).toBeUndefined()
  }
  const roots = ['second', 'first'].map((root) => {
    claimRoot(meta, root)
    return readRoot(meta)
  })
  expect(roots).toEqual(['second', 'second'])
})
