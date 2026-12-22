import { expect, test, type Page } from '@playwright/test'

import type { SceneNode } from '@kalka/scene-graph'

import { LayersPanel } from '#tests/helpers/editor/layers-panel'
import { box } from '#tests/helpers/editor/layout'
import { openEditor, useEditor } from '#tests/helpers/editor/session'
import { editorStore } from '#tests/helpers/editor/store'

const COUNT = 5000
/** How long the list may take to show a document that size, in milliseconds. */
const SOON = 5000

/** Edits a layer without waiting for the canvas, which takes long to paint them all. */
async function edit(page: Page, id: string, change: Partial<SceneNode>): Promise<void> {
  const store = await editorStore(page)
  await store.evaluate((open, [layer, fields]) => open.updateNodeWithUndo(layer, fields, 'Edit'), [
    id,
    change
  ] as const)
  await store.dispose()
  await page.evaluate(() => new Promise(requestAnimationFrame))
}

/** Opens a page of small squares in place of the document, and says when, by the page's clock. */
async function openSquares(page: Page): Promise<number> {
  const store = await editorStore(page)
  const squares = Array.from({ length: COUNT }, (_, index): Partial<SceneNode> => ({
    name: `Square ${index + 1}`,
    x: (index % 40) * 24,
    y: Math.floor(index / 40) * 24,
    width: 16,
    height: 16
  }))
  const opened = await store.evaluate((open, wanted) => {
    const Graph = open.graph.constructor as new () => typeof open.graph
    const graph = new Graph()
    const [sheet] = graph.getPages()
    for (const square of wanted) graph.createNode('RECTANGLE', sheet.id, square)
    const now = performance.now()
    open.replaceGraph(graph)
    return now
  }, squares)
  await store.dispose()
  return opened
}

test('a page of 5,000 layers lists only the rows near the view, and keeps its place', async ({
  page
}) => {
  const editor = await openEditor(page, '/?test&no-rulers')
  const panel = new LayersPanel(editor)
  const opened = await openSquares(page)

  await expect(panel.rows.first()).toHaveText(`Square ${COUNT}`)
  expect(await page.evaluate((since) => performance.now() - since, opened)).toBeLessThan(SOON)
  expect(await panel.rows.count()).toBeLessThan(250)

  const ids = (await editor.layers()).map(({ id }) => id)
  const [bottom, top] = [ids[0], ids[COUNT - 1]]
  const list = page.getByTestId('layers-scroll')
  const place = () => list.evaluate(({ scrollTop }) => scrollTop)

  // Selecting a layer brings its row in view; an edit of one far away must not move the list.
  await editor.select(bottom)
  await expect(panel.named('Square 1')).toBeInViewport()
  const before = await place()
  expect(before).toBeGreaterThan(0)
  await edit(page, top, { x: 32 })
  await expect(panel.named('Square 1')).toBeInViewport()
  expect(await place()).toBe(before)

  // Nor may it take the keyboard from a name being typed.
  await edit(page, bottom, { name: 'Last one' })
  await panel.startRenaming('Last one')
  await edit(page, top, { y: 48 })
  await expect(panel.nameField).toBeFocused()
})

test.describe('choosing rows', () => {
  const editor = useEditor()

  test('Shift takes the rows between two, and the shortcut key adds one', async () => {
    const names = Array.from({ length: 8 }, (_, index) => `Layer ${index + 1}`)
    await editor.arrange(names.map((name) => box(name, 40, 40)))
    const panel = new LayersPanel(editor)

    await panel.named('Layer 2').click()
    await panel.named('Layer 5').click({ modifiers: ['Shift'] })
    await expect(panel.chosen).toHaveText(['Layer 5', 'Layer 4', 'Layer 3', 'Layer 2'])

    await panel.named('Layer 7').click({ modifiers: ['ControlOrMeta'] })
    await expect(panel.chosen).toHaveText(['Layer 7', 'Layer 5', 'Layer 4', 'Layer 3', 'Layer 2'])
  })
})
