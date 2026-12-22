import { expect, type Page } from '@playwright/test'

import { editorStore } from '../editor/store'

/** Adds pages to the open document and stays on the one on screen. */
export async function addPages(page: Page, names: string[]): Promise<void> {
  const store = await editorStore(page)
  await store.evaluate(({ graph, requestRender }, added) => {
    for (const name of added) graph.addPage(name)
    requestRender()
  }, names)
}

/** The name of the page on screen. */
export async function currentPageName(page: Page): Promise<string | undefined> {
  const store = await editorStore(page)
  return store.evaluate(({ graph, state }) => graph.getNode(state.currentPageId)?.name)
}

/** Opens a page from the Pages panel. */
export async function visitPage(page: Page, name: string): Promise<void> {
  // The whole name, because "Chapter 1" is also in "Chapter 10".
  const label = page.getByText(name, { exact: true })
  await page.getByTestId('pages-row').filter({ has: label }).click()
  await expect.poll(() => currentPageName(page)).toBe(name)
}
