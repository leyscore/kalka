import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

/** What layers cannot say: text in the middle of a flex box, sizes in `rem`, colors of `:root`. */
const PAGE = `<style>
  :root { --ink: #0000ff } html { font-size: 62.5% } body { margin: 0; background: #ffffff }
  .title { height: 10rem; display: flex; align-items: center; justify-content: center }
  .title span { width: 4rem; height: 4rem; background: var(--ink) }
</style>
<div class="title"><noscript>No scripts</noscript><span></span></div>`

/** The colors at some places of the first screen, exported at twice its size. */
async function exported(page: Page, format: 'PNG' | 'WEBP', places: [number, number][]) {
  return page.evaluate(
    async ({ format, places }) => {
      const store = window.kalka?.getStore?.()
      const screen = store?.graph.getChildren(store.state.currentPageId)[0]
      const bytes = screen && (await store.renderExportImage([screen.id], 2, format))
      if (!bytes) return null
      const image = await createImageBitmap(new Blob([new Uint8Array(bytes)]))
      const context = new OffscreenCanvas(image.width, image.height).getContext('2d')
      context?.drawImage(image, 0, 0)
      const colorAt = ([x, y]: [number, number]) =>
        [...(context?.getImageData(x * image.width, y, 1, 1).data ?? [])].map(
          // WebP is not exact.
          (channel) => Math.round(channel / 51) * 51
        )
      return places.map(colorAt)
    },
    { format, places }
  )
}

test('an image of a page written as HTML is drawn as the canvas draws it', async ({ page }) => {
  await page.route('https://api.iconify.design/**', (route) => route.fulfill({ json: {} }))
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await page.evaluate(
    (html) => window.kalka?.test?.automation?.('tool', { name: 'write_html', args: { html } }),
    PAGE
  )
  await canvas.waitForRender()

  const middle: [number, number] = [0.5, 100]
  const above: [number, number] = [0.5, 40]
  const beside: [number, number] = [0.1, 100]
  const colors = [
    [0, 0, 255, 255],
    [255, 255, 255, 255],
    [255, 255, 255, 255]
  ]
  expect(await exported(page, 'PNG', [middle, above, beside])).toEqual(colors)
  expect(await exported(page, 'WEBP', [middle, above, beside])).toEqual(colors)
})
