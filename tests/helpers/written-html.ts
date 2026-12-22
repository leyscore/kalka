import type { Page } from '@playwright/test'

import { openEditor } from '#tests/helpers/open-editor'

/**
 * Has pages written as HTML drawn from their layers, as when the setting is off, in the editors
 * this page opens. A test does so to look at the element each layer is drawn as: a text beside
 * others, a list's marks or a cell's border have none of their own in the page's code.
 */
export async function drawFromLayers(page: Page): Promise<void> {
  await page.addInitScript(() => {
    if (window !== window.top) return
    // oxlint-disable-next-line kalka/no-direct-storage-access -- Seeds the page's own storage before the app loads.
    localStorage.setItem('kalka:written-html', 'false')
  })
}

/** Opens the editor and writes a page in it, as an agent does. */
export async function writePage(page: Page, html: string) {
  // The icon list isn't what is tested, and a machine without a network can't fetch it.
  await page.route('https://api.iconify.design/**', (route) => route.fulfill({ json: {} }))
  const canvas = await openEditor(page)
  await page.evaluate(
    (html) => window.kalka?.test?.automation?.('tool', { name: 'write_html', args: { html } }),
    html
  )
  await canvas.waitForRender()
  return canvas
}
