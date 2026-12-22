import { expect, test } from '@playwright/test'

import { OpenDocuments } from '#tests/helpers/editor/documents'
import { openEditor } from '#tests/helpers/editor/session'

test.describe('two open documents', () => {
  let documents: OpenDocuments

  test.beforeEach(async ({ page }) => {
    await openEditor(page)
    documents = new OpenDocuments(page)
    await documents.startNew()
    await expect(documents.all.last()).toHaveAttribute('aria-selected', 'true')
  })

  test('an arrow key brings the next one to the front, and a middle click closes the other', async () => {
    const [first, second] = [documents.all.first(), documents.all.last()]
    await first.focus()
    await first.press('ArrowRight')
    await expect(second).toBeFocused()
    await expect(second).toHaveAttribute('aria-selected', 'true')

    await first.click({ button: 'middle' })
    await expect(documents.all).toHaveCount(1)
    await expect(documents.front).toHaveCount(1)
  })

  test('closing the one behind leaves the front one there', async ({ page }) => {
    const inFront = () => page.evaluateHandle(() => window.kalka?.getStore?.())
    const before = await inFront()
    await documents.close(documents.all.first())
    await expect(documents.all).toHaveCount(1)
    await expect(documents.front).toHaveCount(1)
    expect(await before.evaluate((store, now) => store === now, await inFront())).toBe(true)
  })
})
