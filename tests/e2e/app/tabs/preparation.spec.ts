import { expect, test } from '@playwright/test'

import { OpenDocuments } from '#tests/helpers/editor/documents'
import { openEditor } from '#tests/helpers/editor/session'

test('a document that prepares behind another shows how far it is in its tab only', async ({
  page
}) => {
  await openEditor(page)
  const documents = new OpenDocuments(page)
  const behind = await page.evaluateHandle(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('No open document')
    store.state.documentName = 'Large brochure'
    return store
  })
  await documents.startNew()

  await behind.evaluate(({ preparationController }) => {
    const fonts = { phase: 'resolving-fonts', completed: 3, total: 4, unit: 'fonts' } as const
    preparationController
      .begin({ kind: 'document-open', phase: fonts.phase, subject: 'Large brochure.fig' })
      .update(fonts)
  })

  const progress = documents
    .named('Large brochure')
    .getByRole('progressbar', { name: 'Preparing document' })
  await expect(progress).toHaveAttribute('aria-valuenow', '75')
  await expect(documents.front.getByRole('progressbar')).toHaveCount(0)
  await expect(page.getByTestId('canvas-loading')).toBeHidden()
})
