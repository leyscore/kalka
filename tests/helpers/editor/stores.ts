import { afterEach } from 'bun:test'

import { createEditorStore } from '@/app/editor/session/create'

/** Gives a function that opens a document, as a tab does. After each test those open are closed. */
export function documentsPerTest() {
  const open: ReturnType<typeof createEditorStore>[] = []
  afterEach(() => {
    while (open.length > 0) open.pop()?.dispose()
  })
  return (...from: Parameters<typeof createEditorStore>) => {
    const store = createEditorStore(...from)
    open.push(store)
    return store
  }
}
