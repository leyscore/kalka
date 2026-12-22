import type { Page } from '@playwright/test'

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
