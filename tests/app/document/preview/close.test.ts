import { expect, test } from 'bun:test'

import { closeDocumentPreview, settleDocumentPreview } from '@/app/document/preview'
import { createEditorStore } from '@/app/editor/session/create'

test('a document closed before its canvas drew it is let go at once', async () => {
  const store = createEditorStore()
  const settled = settleDocumentPreview(store, '/work/doc.kalka').then(() => 'let go')
  closeDocumentPreview(store)
  store.dispose()

  const waiting = Bun.sleep(2000).then(() => 'still waiting')
  expect(await Promise.race([settled, waiting])).toBe('let go')
})
