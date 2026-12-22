import 'fake-indexeddb/auto'
import { expect, test } from 'bun:test'

import { commentPlacing, stopCommentPlacing, toggleCommentPlacing } from '@/app/comments/service'

import { documentsPerTest } from '#tests/helpers/editor/stores'

const openDocument = documentsPerTest()

test('picking a tool leaves comment mode', () => {
  const store = openDocument()
  toggleCommentPlacing(store)
  expect(commentPlacing(store)).toBe(true)
  stopCommentPlacing(store)
  expect(commentPlacing(store)).toBe(false)
  // Leaving it twice changes nothing, and the C key turns it back on.
  stopCommentPlacing(store)
  toggleCommentPlacing(store)
  expect(commentPlacing(store)).toBe(true)
})
