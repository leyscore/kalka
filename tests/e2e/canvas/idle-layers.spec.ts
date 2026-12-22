import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { seedLargeDocument } from '#tests/helpers/large-document'

/** How many layers the engine keeps; undefined while the document packs none. */
const packedCount = (page: Page) =>
  page.evaluate(() => {
    const nodes = window.kalka?.getStore?.()?.graph.nodes
    return nodes && 'packedCount' in nodes ? Number(nodes.packedCount) : undefined
  })

test('edits and undo work on layers the engine keeps', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  await seedLargeDocument(page, 4_000)

  // One round leaves the layers alone, the next packs them in idle steps.
  await expect.poll(() => packedCount(page), { timeout: 60_000 }).toBeGreaterThan(4_000)

  const cdp = await page.context().newCDPSession(page)
  await cdp.send('HeapProfiler.collectGarbage')

  const names = await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Kalka store not initialized')
    const card = store.graph.getChildren(store.state.currentPageId)[7]
    const read = () => {
      const node = store.graph.getNode(card.id)
      return [node?.name, node?.x, node?.childIds.length]
    }
    const before = read()
    store.updateNodeWithUndo(card.id, { name: 'Renamed', x: 5 }, 'Rename')
    const edited = read()
    store.undoAction()
    return { before, edited, undone: read() }
  })
  expect(names.edited).toEqual(['Renamed', 5, 10])
  expect(names.undone).toEqual(names.before)
})

test.describe('with the setting off', () => {
  test.use({
    storageState: async ({ baseURL }, use) => {
      if (!baseURL) throw new Error('Browser test baseURL is required')
      const value = JSON.stringify({ version: 1, rendering: { compactLayers: false } })
      const entries = [{ name: 'kalka:preferences:v1', value }]
      await use({
        cookies: [],
        origins: [{ origin: new URL(baseURL).origin, localStorage: entries }]
      })
    }
  })

  test('layers stay objects', async ({ page }) => {
    test.setTimeout(120_000)
    await page.goto('/?test')
    await new CanvasHelper(page).waitForInit()
    await seedLargeDocument(page, 4_000)

    // Longer than the round after which they would be packed.
    await page.waitForTimeout(8_000)
    expect(await packedCount(page)).toBeUndefined()
  })
})
