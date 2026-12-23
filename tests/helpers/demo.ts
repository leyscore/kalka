import type { Page } from '@playwright/test'

/** Waits until the demo document shows its first page, with nothing left to load. */
export async function waitForDemo(page: Page) {
  const firstPage = '01 · Components & variables'
  await page.waitForFunction((name) => {
    const { graph, state } = window.kalka?.getStore?.() ?? {}
    if (!graph || !state || state.preparation) return false
    return graph.getNode(state.currentPageId)?.name === name
  }, firstPage)
}
