import { expect, type Page } from '@playwright/test'

import { openEditor } from '#tests/helpers/open-editor'

/**
 * Leaves the pages written so far to their layers alone, each drawn anew, as a `.fig` opened again
 * does: it holds no code. A test does so to look at the element each layer is drawn as: a text
 * beside others, a list's marks or a cell's border have none of their own in the page's code.
 */
export async function dropCode(page: Page): Promise<void> {
  const show = (visible: boolean) =>
    page.evaluate((visible) => {
      const graph = window.kalka?.getStore?.().graph
      const layers = [...(graph?.getAllNodes() ?? [])]
      for (const { id } of layers) graph?.updateNode(id, { written: null, writtenElement: null })
      for (const { id } of graph?.getPages().flatMap((page) => graph.getChildren(page.id)) ?? [])
        graph?.updateNode(id, { visible })
    }, visible)
  const frames = page.locator('iframe[data-kalka-artboard]')
  await show(false)
  await expect(frames).toHaveCount(0)
  await show(true)
  await expect(frames).not.toHaveCount(0)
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
