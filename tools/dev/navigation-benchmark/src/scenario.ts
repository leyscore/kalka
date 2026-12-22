import type { Page } from '@playwright/test'

/** How many shapes each generated page has. */
const SHAPES = { light: 80, 'large-flat': 5_000, 'raster-stress': 1_000 }

/** What the gesture moves over: a generated page, or a document from the disk. */
export const SCENARIOS = ['light', 'large-flat', 'raster-stress', 'current-document'] as const
export type Scenario = (typeof SCENARIOS)[number]

/** Replaces the page with a grid of shapes that is always the same. */
export async function drawShapes(
  page: Page,
  scenario: Exclude<Scenario, 'current-document'>
): Promise<void> {
  const grid = { count: SHAPES[scenario], hasShadows: scenario === 'raster-stress' }
  await page.evaluate(({ count, hasShadows }) => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Kalka has no document open')
    const { graph } = store
    const parent = store.state.currentPageId
    for (const child of graph.getChildren(parent)) graph.deleteNode(child.id)

    const shadow = {
      type: 'DROP_SHADOW' as const,
      blendMode: 'NORMAL' as const,
      color: { r: 0, g: 0, b: 0, a: 0.35 },
      offset: { x: 8, y: 12 },
      radius: 16,
      spread: 2,
      visible: true
    }
    const perRow = Math.ceil(Math.sqrt(count))
    for (let index = 0; index < count; index++) {
      const isEllipse = index % 3 === 0
      const color = {
        r: 0.2 + (index % 5) * 0.12,
        g: 0.25 + (index % 4) * 0.12,
        b: 0.45 + (index % 3) * 0.15,
        a: 1
      }
      graph.createNode(isEllipse ? 'ELLIPSE' : 'RECTANGLE', parent, {
        x: (index % perRow) * 96,
        y: Math.floor(index / perRow) * 96,
        width: 80,
        height: 80,
        cornerRadius: isEllipse ? 0 : index % 16,
        fills: [{ type: 'SOLID', color, opacity: 1, visible: true }],
        effects: hasShadows && index % 4 === 0 ? [shadow] : []
      })
    }
    store.requestRender()
    return new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve())
    })
  }, grid)
}

/** Opens a document from the disk, and shows all of its page. */
export async function openDocument(page: Page, file: string): Promise<void> {
  // The app only opens what it can fetch, and a server of the app does not have this file.
  const address = '/__navigation-benchmark-document.fig'
  const body = Buffer.from(await Bun.file(file).arrayBuffer())
  await page.route(`**${address}`, (route) =>
    route.fulfill({ body, contentType: 'application/octet-stream' })
  )
  await page.evaluate((path) => window.kalka?.openFile?.(path), address)
  await page.waitForFunction(
    () => {
      const store = window.kalka?.getStore?.()
      return store ? store.graph.getChildren(store.state.currentPageId).length > 0 : false
    },
    undefined,
    { timeout: 90_000 }
  )
  await page.evaluate(() => window.kalka?.getStore?.().zoomToFit())
}
