import type { Page } from '@playwright/test'

import { openEditor } from '#tests/helpers/open-editor'

/**
 * Leaves the pages written so far to their layers alone, as a `.fig` opened again does: it holds
 * no code. A test does so to look at the element each layer is drawn as: a text beside others, a
 * list's marks or a cell's border have none of their own in the page's code.
 */
export async function dropCode(page: Page): Promise<void> {
  await page.evaluate(() => {
    const graph = window.kalka?.getStore?.().graph
    for (const { id } of [...(graph?.getAllNodes() ?? [])])
      graph?.updateNode(id, { written: null, writtenElement: null })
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
