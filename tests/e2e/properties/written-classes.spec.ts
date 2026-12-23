import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

const PAGE = `<style>
  body { margin: 0; padding: 40px; font: 16px/1.5 Arial; background: #fff }
  .card { padding: 24px; background: #eeeeee }
  .k-card { border-radius: 8px }
</style>
<div class="card k-card">Bread</div>
<div class="card k-card">Cake</div>`

async function write(page: Page) {
  // The icon list isn't what is tested, and a machine without a network can't fetch it.
  await page.route('https://api.iconify.design/**', (route) => route.fulfill({ json: {} }))
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await page.evaluate(
    (html) => window.kalka?.test?.automation?.('tool', { name: 'write_html', args: { html } }),
    PAGE
  )
  await canvas.waitForRender()
}

const cards = (page: Page) =>
  page.evaluate(() => {
    const frame = document.querySelector<HTMLIFrameElement>('iframe[data-kalka-artboard]')
    const found = [...(frame?.contentDocument?.querySelectorAll('.card') ?? [])]
    return found.map((card) => frame?.contentWindow?.getComputedStyle(card).backgroundColor)
  })

/** Gives the first card a green background, as the Fill section does. */
async function paintFirst(page: Page) {
  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const frame = document.querySelector<HTMLIFrameElement>('iframe[data-kalka-artboard]')
    const id = frame?.contentDocument?.querySelector('.card')?.getAttribute('data-kalka-id')
    const layer = id ? store?.graph.getNode(id) : undefined
    if (!store || !layer) throw new Error('No card')
    store.select([layer.id])
    const fills = layer.fills.map((fill) => ({ ...fill, color: { r: 0, g: 1, b: 0, a: 1 } }))
    store.updateNodeWithUndo(layer.id, { fills }, 'Change fill')
  })
  await expect.poll(() => cards(page)).toEqual(['rgb(0, 255, 0)', 'rgb(238, 238, 238)'])
}

test('a class of the page takes the changes of one of its elements', async ({ page }) => {
  await write(page)
  await expect(page.getByTestId('html-class-update')).toHaveCount(0)
  await paintFirst(page)

  await page.getByTestId('html-class-update').click()
  await expect.poll(() => cards(page)).toEqual(['rgb(0, 255, 0)', 'rgb(0, 255, 0)'])
  await expect(page.getByTestId('html-class-update')).toHaveCount(0)

  await page.evaluate(() => window.kalka?.getStore?.().undoAction())
  await expect.poll(() => cards(page)).toEqual(['rgb(0, 255, 0)', 'rgb(238, 238, 238)'])
})

test('an element of a page goes back to its class', async ({ page }) => {
  await write(page)
  await paintFirst(page)
  await page.getByTestId('html-class-reset').click()
  await expect.poll(() => cards(page)).toEqual(['rgb(238, 238, 238)', 'rgb(238, 238, 238)'])
})
