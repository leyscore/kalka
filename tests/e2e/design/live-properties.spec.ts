import { expect, test } from '@playwright/test'

import { DesignPanel } from '#tests/helpers/editor/design-panel'
import { place } from '#tests/helpers/editor/layout'
import { useEditor, type Point } from '#tests/helpers/editor/session'

const editor = useEditor()
const panel = new DesignPanel(editor)

const CARD = place(100, 100, 320, 120)

test.beforeEach(async () => {
  const { Card } = await editor.arrange([{ type: 'FRAME', name: 'Card', ...CARD }])
  await editor.select(Card)
  await panel.expectNumbers({ 'X Axis': 100, 'Y Axis': 100, Width: 320, Height: 120 })
})
// A test that fails with the button held would hand it to the next one.
test.afterEach(() => editor.page.mouse.up())

async function moveTo({ x, y }: Point) {
  const at = await editor.spot(x, y)
  await editor.page.mouse.move(at.x, at.y, { steps: 4 })
}

/** Counts the walks over the whole document while something happens. */
async function documentWalks(during: () => Promise<void>): Promise<number> {
  const probe = await editor.page.evaluateHandle(() => {
    const graph = window.kalka?.getStore?.().graph
    if (!graph) throw new Error('No open document')
    const walk = graph.getAllNodes.bind(graph)
    const seen = { walks: 0 }
    graph.getAllNodes = () => {
      seen.walks += 1
      return walk()
    }
    // The method is the prototype's: without this one, the graph has its own again.
    return { seen, stop: () => Reflect.deleteProperty(graph, 'getAllNodes') }
  })
  try {
    await during()
    return await probe.evaluate(({ seen }) => seen.walks)
  } finally {
    await probe.evaluate(({ stop }) => stop())
    await probe.dispose()
  }
}

test('X and Y follow a layer being dragged, without reading the whole document', async () => {
  await moveTo({ x: 250, y: 160 })
  await editor.page.mouse.down()
  await moveTo({ x: 330, y: 195 })
  await panel.expectNumbers({ 'X Axis': 180, 'Y Axis': 135 })
  expect(await editor.selected()).toMatchObject({ x: 180, y: 135 })

  // The recovery copy reads every layer: it is made now, rather than while the walks are counted.
  await editor.page.evaluate(() => window.kalka?.getStore?.().persistRecoveryNow())
  const walks = await documentWalks(async () => {
    await moveTo({ x: 350, y: 205 })
    await panel.expectNumbers({ 'X Axis': 200, 'Y Axis': 145 })
  })
  expect(walks).toBe(0)
})

test('W and H follow a corner being dragged', async () => {
  await moveTo({ x: 420, y: 220 })
  await editor.page.mouse.down()
  for (const [x, y] of [
    [480, 260],
    [500, 270]
  ]) {
    await moveTo({ x, y })
    await panel.expectNumbers({ Width: x - CARD.x, Height: y - CARD.y })
  }
})

for (const [name, start] of [
  ['X Axis', CARD.x],
  ['Width', CARD.width]
] as const) {
  test(`scrubbing ${name} only previews until the button is let go`, async () => {
    const version = () =>
      editor.page.evaluate(() => window.kalka?.getStore?.().state.sceneVersion ?? null)
    const before = await version()
    await panel.holdScrub(name, 20)
    await panel.expectNumbers({ [name]: start + 20 })
    expect(await version()).toBe(before)

    await editor.page.mouse.up()
    await expect.poll(version).not.toBe(before)
    await panel.expectNumbers({ [name]: start + 20 })
    // The field keeps the keyboard after a scrub, so the history is walked from the Edit command.
    await editor.page.evaluate(() => window.kalka?.getStore?.().undoAction())
    await panel.expectNumbers({ [name]: start })
  })
}
