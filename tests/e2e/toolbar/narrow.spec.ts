import { expect, test, type Page } from '@playwright/test'

import { openEditor } from '#tests/helpers/open-editor'

// French, whose names are among the longest the bar holds.
test.use({ locale: 'fr-FR' })

/** The buttons of the toolbar that something covers or that stand outside the canvas. */
function outOfReach(page: Page) {
  return page.getByTestId('toolbar').evaluate((bar) => {
    const canvas = bar.closest('#canvas')?.getBoundingClientRect()
    if (!canvas) throw new Error('The toolbar is not on the canvas between the panels')
    return [...bar.querySelectorAll('button')]
      .filter((button) => {
        const { left, right, top, bottom } = button.getBoundingClientRect()
        const inside =
          left >= canvas.left &&
          right <= canvas.right &&
          top >= canvas.top &&
          bottom <= canvas.bottom
        const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2)
        return !inside || !button.contains(hit)
      })
      .map((button) => button.getAttribute('aria-label'))
  })
}

test('every tool stays in reach between the two panels of a small window', async ({ page }) => {
  const canvas = await openEditor(page)
  const ask = page.getByTestId('toolbar-ask-ai')

  await page.setViewportSize({ width: 1440, height: 720 })
  await expect(ask).toHaveText(/Demander à l.IA/)
  await expect(ask.locator('span')).toBeVisible()

  // The size the desktop app opens at: one row, the agent's button down to its icon.
  await page.setViewportSize({ width: 1080, height: 720 })
  await expect(ask.locator('span')).toBeHidden()
  await expect(ask).toHaveAccessibleName(/Demander à l.IA/)
  await expect.poll(() => outOfReach(page)).toEqual([])
  const { height = 0 } = (await page.getByTestId('toolbar').boundingBox()) ?? {}
  expect(height).toBeLessThan(60)

  for (const width of [960, 800]) {
    await page.setViewportSize({ width, height: 720 })
    await expect.poll(() => outOfReach(page), `${width} px wide`).toEqual([])
  }
  canvas.assertNoErrors()
})

test('the bar under a selected screen folds rather than losing its last actions', async ({
  page
}) => {
  await page.setViewportSize({ width: 1080, height: 720 })
  const canvas = await openEditor(page)
  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Store not available')
    const { currentPageId } = store.state
    // As tall as the canvas, so the bar sits as low as it goes, just over the tools.
    const screen = store.graph.createNode('FRAME', currentPageId, { width: 300, height: 540 })
    store.select([screen.id])
  })
  const bar = page.getByTestId('selection-bar')
  await expect(bar).toBeVisible()
  const last = bar.getByRole('button').last()
  await expect
    .poll(async () => {
      const [outer, inner] = [await bar.boundingBox(), await last.boundingBox()]
      return outer && inner ? inner.x + inner.width <= outer.x + outer.width : false
    })
    .toBe(true)
  const [tools, box] = [await page.getByTestId('toolbar').boundingBox(), await bar.boundingBox()]
  if (!tools || !box) throw new Error('Both bars show')
  expect(box.y + box.height).toBeLessThanOrEqual(tools.y)
  canvas.assertNoErrors()
})
