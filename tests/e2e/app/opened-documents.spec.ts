import { test as base, expect, type Locator } from '@playwright/test'

import { OpenDocuments } from '#tests/helpers/editor/documents'
import { openEditor } from '#tests/helpers/editor/session'
import { visitPage } from '#tests/helpers/pages'

const test = base.extend<{ documents: OpenDocuments }>({
  documents: async ({ page }, use) => {
    await openEditor(page)
    await use(new OpenDocuments(page))
  }
})

/** A document without changes shows no dot and closes without a question. */
async function expectSaved(documents: OpenDocuments, tab: Locator) {
  await expect(documents.unsaved(tab)).toHaveCount(0)
  await documents.close(tab)
  await expect(tab).toHaveCount(0)
  await expect(documents.question).toHaveCount(0)
}

// Showing a page lays it out, which moves and sizes its layers again. That is not an edit.
test('a .fig file that was only opened has nothing to save', async ({ documents }) => {
  await expectSaved(documents, await documents.openFixture('gold-preview.fig'))
})

// The layers of a page are read from the file once the page is first shown.
test('a .fig file whose other page was looked at has nothing to save', async ({
  page,
  documents
}) => {
  const tab = await documents.openFixture('slots.fig')
  await visitPage(page, 'Slots fixture')
  await documents.untilReady()
  await expectSaved(documents, tab)
})
