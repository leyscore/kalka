import { expect, test } from '@playwright/test'

import { ROTATION_HANDLE_DISTANCE } from '@kalka/core/constants'

import { pointAt, stateOf, whileDragging } from '#tests/helpers/editor/gesture'
import { box } from '#tests/helpers/editor/layout'
import { useEditor } from '#tests/helpers/editor/session'
import { editorStore } from '#tests/helpers/editor/store'
import { applyFixtureTransform } from '#tests/helpers/geometry'

const editor = useEditor()

test('a selection rectangle takes the shapes it touches, and none over empty canvas', async () => {
  const left = await editor.draw('r', 100, 100, 80, 80)
  const right = await editor.draw('r', 250, 100, 80, 80)
  await editor.press('Escape')

  await editor.drag({ x: 70, y: 70 }, { x: 370, y: 230 })
  expect(new Set(await editor.selection())).toEqual(new Set([left.id, right.id]))

  await editor.drag({ x: 500, y: 450 }, { x: 620, y: 570 })
  expect(await editor.selection()).toEqual([])
})

test('Alt-dragging a shape leaves it in place and drops a copy', async () => {
  const shape = await editor.draw('r', 100, 100, 80, 80)
  await editor.page.keyboard.down('Alt')
  await editor.drag({ x: 140, y: 140 }, { x: 280, y: 140 })
  await editor.page.keyboard.up('Alt')

  const [first, copy, ...others] = await editor.layers()
  expect(others).toEqual([])
  expect(first).toMatchObject({ id: shape.id, x: 100, y: 100 })
  expect(copy).toMatchObject({ width: 80, height: 80, y: 100 })
  expect(copy.x).toBeGreaterThan(200)
})

test('Mod+D adds a copy of the selected shape', async () => {
  const { id, width, height } = await editor.draw('r', 200, 200, 80, 80)
  await editor.press('Mod+d')
  await expect.poll(async () => (await editor.layers()).length).toBe(2)
  const copy = await editor.selected()
  expect(copy.id).not.toBe(id)
  expect(copy).toMatchObject({ width, height })
})

test('a shape grows as its bottom right corner is dragged out', async () => {
  const { id } = await editor.draw('r', 100, 100, 100, 100)
  await editor.drag({ x: 200, y: 200 }, { x: 250, y: 250 })
  const grown = await editor.layer(id)
  expect(grown).toMatchObject({ x: 100, y: 100 })
  expect(grown.width).toBeGreaterThan(120)
  expect(grown.height).toBeGreaterThan(120)
})

test.describe('resizing off the pixel grid', () => {
  const snapTo = async (pixelGrid: boolean, objects = false) => {
    const store = await editorStore(editor.page)
    await store.evaluate(
      ({ state }, chosen) => {
        state.snappingPreferences = chosen
      },
      { geometry: true, objects, pixelGrid }
    )
  }

  test.afterEach(() => snapTo(true, true))

  test('sizes land on whole pixels when asked, unless Control is held', async () => {
    await snapTo(false)
    const { Tile } = await editor.arrange([
      { type: 'RECTANGLE', name: 'Tile', x: 100.25, y: 100.25, width: 100, height: 100 }
    ])
    await editor.select(Tile)
    const size = async () => {
      const { width, height } = await editor.layer(Tile)
      return [width, height]
    }

    await editor.drag({ x: 200.25, y: 200.25 }, { x: 206.25, y: 207.25 })
    expect(await size()).toEqual([106, 107])

    // Free of the grid, the corner keeps the quarter of a pixel it started with.
    await snapTo(true)
    await editor.page.keyboard.down('Control')
    await editor.drag({ x: 206.25, y: 207.25 }, { x: 212.25, y: 214.25 })
    await editor.page.keyboard.up('Control')
    expect(await size()).toEqual([112, 114])

    await editor.drag({ x: 212.25, y: 214.25 }, { x: 218.25, y: 221.25 })
    expect(await size()).toEqual([117.75, 120.75])
  })
})

test('the handle over a shape turns it, shown live and written on release', async () => {
  const { id, rotation } = await editor.draw('r', 200, 200, 100, 100)
  const handle = { x: 250, y: 200 - ROTATION_HANDLE_DISTANCE }
  const live = await whileDragging(editor, handle, { x: handle.x + 60, y: handle.y + 60 }, () =>
    stateOf(editor, 'rotationPreview')
  )
  expect(live).toMatchObject({ nodeId: id })
  expect(live?.angle).not.toBe(rotation)

  expect(await stateOf(editor, 'rotationPreview')).toBeNull()
  expect((await editor.layer(id)).rotation).toBe(live?.angle)
})

test('a shape under the pointer is outlined on the canvas', async () => {
  await editor.draw('r', 200, 200, 100, 100)
  await editor.press('Escape')
  await editor.canvas.hover(500, 500)
  const atRest = await editor.canvas.screenshotCanvas()
  await editor.canvas.hover(250, 250)
  expect(atRest.equals(await editor.canvas.screenshotCanvas())).toBe(false)
})

for (const rotation of [0, 35]) {
  test(`a layer is found where it is drawn in a frame turned ${rotation}°`, async () => {
    const card = {
      ...box('Card', 240, 160, 180, 160),
      type: 'FRAME' as const,
      rotation,
      flipX: false,
      flipY: false
    }
    const { Badge } = await editor.arrange([{ ...card, holds: [box('Badge', 60, 40, 65, 45)] }])
    const middle = applyFixtureTransform(card, { x: 95, y: 65 })

    await pointAt(editor, middle)
    await expect.poll(() => stateOf(editor, 'hoveredNodeId')).toBe(Badge)
    await editor.click(middle.x, middle.y)
    await expect.poll(() => editor.selection()).toEqual([Badge])

    await pointAt(editor, { x: 200, y: 180 })
    await expect.poll(() => stateOf(editor, 'hoveredNodeId')).not.toBe(Badge)
  })
}
