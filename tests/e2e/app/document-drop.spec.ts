import { test as base, expect } from '@playwright/test'

import { OpenDocuments } from '#tests/helpers/editor/documents'
import { openEditor } from '#tests/helpers/editor/session'
import { testPath } from '#tests/helpers/paths'

const test = base.extend<{ documents: OpenDocuments }>({
  documents: async ({ page }, use) => {
    await openEditor(page)
    await use(new OpenDocuments(page))
  }
})

test('a design let go over the canvas opens in a tab of its own', async ({ documents }) => {
  await documents.drop(testPath('fixtures', 'circle-text.fig'))
  await expect(documents.front).toContainText('circle-text')
})

test('a file that is neither a design nor a picture is refused by name', async ({
  page,
  documents
}) => {
  await documents.drop({ name: 'notes.txt', text: 'hello' })
  await expect(page.locator('[data-slot="toast"]')).toContainText('Could not open “notes.txt”')
  await expect(documents.all).toHaveCount(1)
})

test('an SVG becomes a layer of the open document', async ({ page, documents }) => {
  const name = (await documents.front.textContent()) ?? ''
  await documents.drop({
    name: 'mark.svg',
    text: '<svg width="20" height="20"><rect width="20" height="20" fill="#f00"/></svg>'
  })

  await expect(page.getByTestId('layers-item').filter({ hasText: 'mark' })).toHaveCount(1)
  await expect(page.locator('[data-slot="toast"]')).toHaveCount(0)
  await expect(documents.all).toHaveText([name])
})
