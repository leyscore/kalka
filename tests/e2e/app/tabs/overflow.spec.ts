import { expect, test } from '@playwright/test'

import { OpenDocuments } from '#tests/helpers/editor/documents'
import { openEditor } from '#tests/helpers/editor/session'

const WHOLE = { ratio: 0.99 }

test.use({ contextOptions: { reducedMotion: 'reduce' } })

test('more tabs than fit scroll, with the front tab and the plus in view', async ({ page }) => {
  await openEditor(page)
  const documents = new OpenDocuments(page)
  await documents.startNew(19)
  const [first, last] = [documents.all.first(), documents.all.last()]

  await expect(last).toHaveAttribute('aria-selected', 'true')
  await expect(last).toBeInViewport(WHOLE)
  await expect(documents.plus).toBeInViewport({ ratio: 1 })
  await expect(first).not.toBeInViewport()

  // Scrolling back to the first tab does not pull the row to the one in front.
  await last.hover()
  await page.mouse.wheel(-10_000, 0)
  await expect(first).toBeInViewport(WHOLE)
  await page.evaluate(async () => {
    for (const _ of 'ab') await new Promise(requestAnimationFrame)
  })
  await expect(first).toBeInViewport(WHOLE)
  await expect(last).not.toBeInViewport()

  // The arrow points to the hidden tabs, on the right now, and goes there.
  const arrow = page.getByTestId('tabbar-scroll')
  await expect(arrow).not.toHaveAttribute('data-start')
  await arrow.click()
  await expect(first).not.toBeInViewport(WHOLE)
})
