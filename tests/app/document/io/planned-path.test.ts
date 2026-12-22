import { expect, test } from 'bun:test'

import { createEditorStore } from '@/app/editor/session'

test.each([
  ['/home/ada/designs/shop.fig', 'shop'],
  ['C:\\Users\\Ada\\shop.v2.fig', 'shop.v2'],
  ['/tmp/Untitled', 'Untitled']
])('a document to be saved at %s is called %s', (path, name) => {
  const store = createEditorStore()
  store.setPlannedFilePath(path)
  expect(store.state.documentName).toBe(name)
  store.dispose()
})
