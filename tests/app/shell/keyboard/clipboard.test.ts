import { afterEach, expect, spyOn, test } from 'bun:test'

import { forgetCopy } from '@/app/editor/clipboard/last-copy'
import { clipboardOn } from '@/app/editor/clipboard/system'
import { createEditorStore } from '@/app/editor/session/create'
import { copyAndDeleteSelection } from '@/app/shell/keyboard/clipboard'

import { clipboardWith, fullClipboard } from '#tests/helpers/clipboard'

afterEach(forgetCopy)

function withCard() {
  const store = createEditorStore()
  const { id } = store.graph.createNode('RECTANGLE', store.state.currentPageId)
  store.select([id])
  return { store, isThere: () => store.graph.getNode(id) !== undefined }
}

test('⌘X takes the selection away once it is copied, and only then', async () => {
  const { store, isThere } = withCard()
  expect(await copyAndDeleteSelection(store, clipboardOn(fullClipboard))).toBe(false)
  expect(isThere()).toBe(true)
  expect(await copyAndDeleteSelection(store, clipboardOn(clipboardWith(null)))).toBe(true)
  expect(isThere()).toBe(false)
})

test('⌘X leaves the selection when the clipboard fails altogether', async () => {
  const { store, isThere } = withCard()
  const warn = spyOn(console, 'warn').mockImplementation(() => undefined)
  const broken = { copy: () => Promise.reject(new Error('No clipboard')), paste: async () => false }
  expect(await copyAndDeleteSelection(store, broken)).toBe(false)
  expect(isThere()).toBe(true)
  warn.mockRestore()
})
