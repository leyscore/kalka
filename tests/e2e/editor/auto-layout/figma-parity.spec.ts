import { expect, test } from '@playwright/test'

import { box, evenPadding, place } from '#tests/helpers/editor/layout'
import { useEditor } from '#tests/helpers/editor/session'
import { textLayer } from '#tests/helpers/editor/text'
import { propertySection } from '#tests/helpers/properties'
import { getNodeById } from '#tests/helpers/store'

const editor = useEditor('/')

/** A row of three 80 x 50 rectangles, or the same rectangles loose on the page. */
async function setup(inRow: boolean) {
  // Loose, they sit 24 apart in a row, the last one first in the layer stack.
  const names = ['Last', 'First', 'Middle']
  const tiles = names.map((name, i) => box(name, 80, 50, 100 + ((i + 2) % 3) * 104, 100))
  const made = await editor.arrange(
    inRow
      ? [
          {
            type: 'FRAME',
            name: 'Row',
            ...place(100, 100, 300, 100),
            layoutMode: 'HORIZONTAL',
            primaryAxisSizing: 'HUG',
            counterAxisSizing: 'HUG',
            itemSpacing: 16,
            ...evenPadding(20),
            holds: tiles
          }
        ]
      : tiles
  )
  const ids = names.map((name) => made[name])
  await editor.select(...(inRow ? [made.Row] : ids))
  return { frameId: made.Row, ids }
}

test('Shift+A keeps the gap, the flow and the order of the layers it wraps', async () => {
  const { canvas, page } = editor
  const { ids } = await setup(false)
  await canvas.waitForRender()

  await canvas.pressKey('Shift+A')
  await canvas.waitForRender()

  const frameId = await page.evaluate(
    () => [...(window.kalka?.getStore?.().state.selectedIds ?? [])][0]
  )
  const frame = await getNodeById(page, frameId)
  expect(frame?.layoutMode).toBe('HORIZONTAL')
  expect(frame?.itemSpacing).toBe(24)
  expect(frame?.childIds).toEqual([ids[1], ids[2], ids[0]])
})

test('Shift+A on a frame reads a row from the layers already side by side in it', async () => {
  const { canvas, page } = editor
  const { Card, Right, Left } = await editor.arrange([
    {
      type: 'FRAME',
      name: 'Card',
      ...place(100, 100, 540, 540),
      holds: [box('Right', 144, 54, 216, 54), box('Left', 144, 54, 36, 54)]
    }
  ])
  await editor.select(Card)

  await canvas.pressKey('Shift+A')
  await canvas.waitForRender()

  const frame = await getNodeById(page, Card)
  expect(frame).toMatchObject({
    layoutMode: 'HORIZONTAL',
    itemSpacing: 36,
    width: 540,
    height: 540,
    childIds: [Left, Right]
  })
})

test('Absolute position takes a layer out of the flow where it is, in one undo step', async () => {
  const { canvas, page } = editor
  const { frameId, ids } = await setup(true)
  // The row lays the layers out in stack order, so the middle one is the second made.
  const [middle, last] = [ids[1], ids[2]]
  await page.evaluate((id) => window.kalka?.getStore?.().select([id]), middle)
  await canvas.waitForRender()
  const before = await getNodeById(page, middle)
  const lastBefore = await getNodeById(page, last)

  const toggle = propertySection(page, 'Position').getByRole('button', {
    name: 'Absolute position'
  })
  await toggle.click()
  await canvas.waitForRender()

  const placed = await getNodeById(page, middle)
  expect(placed?.layoutPositioning).toBe('ABSOLUTE')
  expect([placed?.x, placed?.y]).toEqual([before?.x, before?.y])
  // The next layer takes its place in the flow, and constraints apply to the absolute layer.
  expect((await getNodeById(page, last))?.x).toBe(before?.x)
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect(propertySection(page, 'Constraints')).toBeVisible()

  await canvas.undo()
  await canvas.waitForRender()
  expect((await getNodeById(page, middle))?.layoutPositioning).toBe('AUTO')
  expect((await getNodeById(page, last))?.x).toBe(lastBefore?.x)
  expect((await getNodeById(page, frameId))?.layoutMode).toBe('HORIZONTAL')
})

test('dragging a gap or a padding of the selected frame changes it, in one undo step', async () => {
  const { canvas, page } = editor
  const { frameId } = await setup(true)
  await canvas.waitForRender()

  // The first gap: the frame's left padding, an 80 px layer, then 8 px into the 16 px gap.
  const gapX = 100 + 20 + 80 + 8
  await canvas.hover(gapX, 150)
  await canvas.drag(gapX, 150, gapX + 10, 150)
  await canvas.waitForRender()
  expect((await getNodeById(page, frameId))?.itemSpacing).toBe(26)
  expect((await getNodeById(page, frameId))?.x).toBe(100)

  // The top padding grows as its band is dragged down.
  await canvas.hover(250, 110)
  await canvas.drag(250, 110, 250, 122)
  await canvas.waitForRender()
  expect((await getNodeById(page, frameId))?.paddingTop).toBe(32)

  await canvas.undo()
  expect((await getNodeById(page, frameId))?.paddingTop).toBe(20)
  await canvas.undo()
  expect((await getNodeById(page, frameId))?.itemSpacing).toBe(16)
})

test('Shift+A lays a turned line out by the box around it, and the model follows', async () => {
  const { canvas, page } = editor
  const ids = await editor.arrange([
    textLayer('Label', { x: 100, y: 100, fontSize: 16, textAutoResize: 'WIDTH_AND_HEIGHT' }),
    { type: 'LINE', name: 'Line', x: 200, y: 100, width: 100, height: 0, rotation: 21.8 },
    box('End', 40, 20, 320, 100)
  ])
  await editor.page.evaluate((id) => window.kalka?.getStore?.()?.runLayoutForNode(id), ids.Label)
  await editor.select(ids.Label, ids.Line, ids.End)
  await canvas.pressKey('Shift+A')
  await canvas.waitForRender()

  // The line sits in the flow one gap from each neighbour, by the box around it as drawn, and
  // the hugging frame holds that box rather than the line's own zero height.
  const placed = () =>
    page.evaluate((layers) => {
      const graph = window.kalka?.getStore?.().graph
      const [text, line, rect] = [layers.Label, layers.Line, layers.End].map((id) =>
        graph?.getNode(id)
      )
      const frame = line?.parentId ? graph?.getNode(line.parentId) : undefined
      if (!text || !line || !rect || !frame) return null
      const angle = (line.rotation * Math.PI) / 180
      return {
        gapBefore: Math.round(line.x - (text.x + text.width)),
        gapAfter: Math.round(rect.x - (line.x + line.width * Math.cos(angle))),
        holdsLine:
          frame.height >=
          line.width * Math.sin(angle) + frame.paddingTop + frame.paddingBottom - 0.1
      }
    }, ids)
  await expect.poll(async () => (await placed())?.holdsLine).toBe(true)
  const result = await placed()
  expect(result?.gapBefore).toBeGreaterThan(0)
  expect(result?.gapAfter).toBe(result?.gapBefore)
})
