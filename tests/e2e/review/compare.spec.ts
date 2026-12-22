import { expect, test, type Page } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'
import { pickMoreTool } from '#tests/helpers/editor/more-tools'

/** Compare: two frames at one width, side by side, overlaid, or with their differences outlined. */

async function twoCards(page: Page) {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Store not available')
    const pageId = store.state.currentPageId
    const solid = (r: number, g: number, b: number) => [
      { type: 'SOLID' as const, color: { r, g, b, a: 1 }, opacity: 1, visible: true }
    ]
    const make = (name: string, x: number, accent: number) => {
      const frame = store.graph.createNode('FRAME', pageId, {
        name,
        x,
        y: 40,
        width: 320,
        height: 240,
        fills: solid(1, 1, 1)
      })
      store.graph.createNode('RECTANGLE', frame.id, {
        name: 'Accent',
        x: 40,
        y: 40,
        width: 120,
        height: 60,
        fills: solid(accent, 0.2, 0.2)
      })
      return frame.id
    }
    const mockup = make('Mockup', 40, 0.9)
    make('Build', 420, 0.1)
    store.select([mockup])
  })
}

test('compares the selected frame with its neighbour in three modes', async ({ page }) => {
  await twoCards(page)
  await pickMoreTool(page, 'compare')
  const view = page.locator('[data-slot="compare-view"]')
  await expect(view).toHaveAttribute('data-mode', 'side')
  await expect(view.locator('img')).toHaveCount(2)
  await expect(page.locator('[data-slot="compare-status"]')).toContainText('320 px')

  await view.getByRole('button', { name: 'Overlay', exact: true }).click()
  await expect(view).toHaveAttribute('data-mode', 'overlay')
  await expect(page.locator('[data-slot="compare-opacity"] input')).toHaveValue('50')

  await view.getByRole('button', { name: 'Differences', exact: true }).click()
  await expect(page.locator('[data-slot="compare-area"]')).toHaveCount(1)
  await expect(page.locator('[data-slot="compare-status"]')).toContainText('1 area differs')

  // While it compares, its own button stands in the toolbar, beside the menu it came from.
  const tool = page.getByTestId('toolbar-compare')
  await expect(tool).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(view).toHaveCount(0)
  await expect(tool).toHaveCount(0)
})

test('with nothing selected, compares the first frame of a page of versions', async ({ page }) => {
  await twoCards(page)
  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Store not available')
    store.graph.createNode('FRAME', store.state.currentPageId, {
      name: 'Third',
      x: 800,
      y: 40,
      width: 320,
      height: 240
    })
    store.select([])
  })
  await pickMoreTool(page, 'compare')
  const view = page.locator('[data-slot="compare-view"]')
  await expect(view.locator('img')).toHaveCount(2)
  await expect(view.locator('[data-slot="compare-bar"]')).toContainText('Mockup')
})

test('opens on a document that replaced the one the tab started with, as an opened file does', async ({
  page
}) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Store not available')
    const first = store.graph
    const Graph = first.constructor as new () => typeof first
    store.replaceGraph(new Graph())
    const pageId = store.state.currentPageId
    const ids = ['A', 'B', 'C'].map(
      (letter, index) =>
        store.graph.createNode('FRAME', pageId, {
          name: `Version ${letter}`,
          x: index * 400,
          width: 320,
          height: 240
        }).id
    )
    store.select([ids[1] ?? ''])
  })
  await pickMoreTool(page, 'compare')
  const view = page.locator('[data-slot="compare-view"]')
  await expect(view.locator('img')).toHaveCount(2)
  await expect(view.locator('[data-slot="compare-bar"]')).toContainText('Version B')
})
