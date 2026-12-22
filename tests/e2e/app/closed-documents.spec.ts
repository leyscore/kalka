import { expect, test, type Page } from '@playwright/test'

import { OpenDocuments } from '#tests/helpers/editor/documents'
import { openEditor } from '#tests/helpers/editor/session'

const renderers = (page: Page) =>
  page.evaluate(() => window.kalka?.getStore?.()?.canvasRenderers.length ?? 0)

// Closed documents once stayed in memory for good: held by CanvasKit's table of WebGL contexts,
// by the text measurer an editor shares with the app, by effects a component starts as it is set
// up and by subscriptions of the whole app. A canvas closing also handed its renderers to the
// document that came to the front, which kept the canvas and its interface.
test('closing a document lets go of it', async ({ page }) => {
  test.setTimeout(90_000)
  await openEditor(page)
  const documents = new OpenDocuments(page)
  const closed = await page.evaluateHandle((): WeakRef<object>[] => [])

  // The first takes the place of the blank document and stays open.
  await documents.openFixture('gold-preview.fig')
  await expect.poll(() => renderers(page)).toBeGreaterThan(0)
  const kept = await renderers(page)

  for (const _ of ['one', 'two', 'three']) {
    await documents.openFixture('gold-preview.fig')
    await closed.evaluate(async (graphs) => {
      const store = window.kalka?.getStore?.()
      if (!store) throw new Error('No open document')
      // The document loads CanvasKit once it needs it, and must let go of that too.
      await store.loadCanvasKit()
      graphs.push(new WeakRef(store.graph))
    })
    await documents.close()
    await expect(documents.all).toHaveCount(1)
  }

  const memory = await page.context().newCDPSession(page)
  await expect
    .poll(
      async () => {
        await memory.send('HeapProfiler.collectGarbage')
        return closed.evaluate((graphs) => graphs.map((graph) => Boolean(graph.deref())))
      },
      { timeout: 15_000 }
    )
    .toEqual([false, false, false])
  // The canvas of the one left open draws again, with as many renderers as before.
  await expect.poll(() => renderers(page)).toBe(kept)
})
