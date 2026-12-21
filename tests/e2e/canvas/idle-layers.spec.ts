import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { seedLargeDocument } from '#tests/helpers/large-document'

test.use({
  storageState: async ({ baseURL }, use) => {
    if (!baseURL) throw new Error('Browser test baseURL is required')
    const entries = [{ name: 'kalka:pack-idle-nodes', value: 'true' }]
    await use({
      cookies: [],
      origins: [{ origin: new URL(baseURL).origin, localStorage: entries }]
    })
  }
})

test('edits and undo work on layers the engine keeps', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  await seedLargeDocument(page, 4_000)

  // One round leaves the layers alone, the next packs them in idle steps.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const nodes = window.kalka?.getStore?.()?.graph.nodes
          return nodes && 'packedCount' in nodes ? Number(nodes.packedCount) : 0
        }),
      { timeout: 60_000 }
    )
    .toBeGreaterThan(4_000)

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
