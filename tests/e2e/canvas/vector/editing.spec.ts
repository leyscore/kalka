import { expect, test } from '@playwright/test'

import type { GeometryPath } from '@kalka/scene-graph'

import { stateOf, whileDragging } from '#tests/helpers/editor/gesture'
import { box } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { useEditor } from '#tests/helpers/editor/session'
import { editorStore } from '#tests/helpers/editor/store'
import { vectorNetwork, vectorSegment, vectorVertex } from '#tests/helpers/vector-network'

const editor = useEditor('/?test&no-chrome&no-rulers')

/** The points of the path being edited, or null when none is. */
const editedPoints = async () =>
  (await stateOf(editor, 'nodeEditState'))?.vertices.map(({ x, y }) => ({ x, y })) ?? null

/** The first point of a path as the document holds it. */
async function firstPoint(id: string) {
  const first = (await editor.layer(id)).vectorNetwork?.vertices[0]
  return first && { x: first.x, y: first.y }
}

/** The four corners of a 100 px square, clockwise from its top left. */
const square = (left: number) =>
  [
    [left, 0],
    [left + 100, 0],
    [left + 100, 100],
    [left, 100]
  ] as const

/** The outline of such a square as files keep it: a command byte, then where it goes. */
function squareOutline(left: number): GeometryPath {
  const bytes = square(left).flatMap(([x, y], corner) => [
    corner === 0 ? 1 : 2,
    ...new Uint8Array(new Float32Array([x, y]).buffer)
  ])
  return { windingRule: 'NONZERO', commandsBlob: Uint8Array.from([...bytes, 0]) }
}

test('a path being edited is drawn over its turned layer, with the fill it has by then', async () => {
  const edges = [0, 4].flatMap((first) =>
    [0, 1, 2, 3].map((step) => vectorSegment(first + step, first + ((step + 1) % 4)))
  )
  edges[0] = vectorSegment(0, 1, { x: 20, y: 20 }, { x: -20, y: 0 })
  const { Halves } = await editor.arrange([
    {
      ...box('Edit host', 400, 300, 220, 120),
      type: 'FRAME',
      rotation: 30,
      fills: [solidPaint(0.95, 0.95, 0.97)],
      holds: [
        {
          ...box('Halves', 200, 100, 60, 80),
          type: 'VECTOR',
          rotation: 20,
          fills: [solidPaint(0.23, 0.51, 0.96)],
          fillGeometry: [
            squareOutline(0),
            { ...squareOutline(100), fills: [solidPaint(1, 0.4, 0)] }
          ],
          vectorNetwork: vectorNetwork(
            [...square(0), ...square(100)].map(([x, y]) => vectorVertex(x, y)),
            edges,
            [
              { windingRule: 'NONZERO', loops: [[0, 1, 2, 3]] },
              { windingRule: 'NONZERO', loops: [[4, 5, 6, 7]] }
            ]
          )
        }
      ]
    }
  ])
  await editor.select(Halves)
  await editor.press('Enter')
  await expect.poll(editedPoints).toHaveLength(8)
  // The far corner of the orange half moves, as in the middle of a drag, with no pointer to draw.
  const store = await editorStore(editor.page)
  await store.evaluate((open) => {
    const corner = open.getNodeEditState()?.vertices[6]
    if (corner) corner.x += 30
    open.requestRender()
  })
  await editor.canvas.waitForRender()
  expect(await editor.canvas.screenshotCanvasRegion()).toMatchSnapshot(
    'vector-edit-mode-overlay.png'
  )
})

test('a point of a curve drawn with the pen moves with the pointer and is written on release', async () => {
  await editor.press('p')
  await editor.click(180, 180)
  await editor.drag({ x: 240, y: 140 }, { x: 280, y: 120 }, 4)
  await editor.drag({ x: 420, y: 320 }, { x: 460, y: 360 }, 4)
  expect((await editor.view()).tool).toBe('PEN')
  expect((await stateOf(editor, 'penState'))?.vertices.length).toBeGreaterThanOrEqual(2)
  await editor.press('Enter')

  await expect.poll(async () => (await editor.layers()).map(({ type }) => type)).toEqual(['VECTOR'])
  const [{ id }] = await editor.layers()
  const before = await firstPoint(id)
  await editor.select(id)
  await editor.press('Enter')
  await expect.poll(editedPoints).not.toBeNull()

  const [first] = (await editedPoints()) ?? []
  await editor.drag(first, { x: first.x + 35, y: first.y + 20 }, 5)
  const [moved] = (await editedPoints()) ?? []
  expect(moved.x).toBeGreaterThan(first.x + 20)
  expect(moved.y).toBeGreaterThan(first.y + 10)
  expect(await firstPoint(id)).not.toEqual(before)
})

test('a point snaps to the side of a layer beside it, along a guide, unless Control is held', async () => {
  const { Path } = await editor.arrange([
    {
      ...box('Path', 100, 100, 100, 100),
      type: 'VECTOR',
      vectorNetwork: vectorNetwork(
        [vectorVertex(0, 0), vectorVertex(100, 0), vectorVertex(100, 100)],
        [vectorSegment(0, 1), vectorSegment(1, 2)]
      )
    },
    box('Neighbour', 100, 140, 300, 80)
  ])
  await editor.select(Path)
  await editor.press('Enter')
  await expect.poll(editedPoints).toHaveLength(3)
  const seen = async () => ({
    point: (await editedPoints())?.[0],
    guides: await stateOf(editor, 'snapGuides')
  })
  const near = { x: 297, y: 100 }
  const side = { x: 300, y: 100 }

  const held = await whileDragging(editor, { x: 100, y: 100 }, near, seen)
  expect(held.point).toEqual(side)
  expect(held.guides).toContainEqual({ axis: 'x', position: 300, from: 80, to: 220 })

  await expect.poll(seen).toEqual({ point: side, guides: [] })
  expect(await firstPoint(Path)).toBeDefined()
  // Let go, it no longer follows the pointer.
  await editor.canvas.hover(420, 260)
  expect((await seen()).point).toEqual(side)

  const freely = await whileDragging(editor, side, side, async () => {
    await editor.page.keyboard.down('Control')
    const at = await editor.spot(near.x, near.y)
    await editor.page.mouse.move(at.x, at.y, { steps: 3 })
    const found = await seen()
    await editor.page.keyboard.up('Control')
    return found
  })
  expect(freely).toEqual({ point: near, guides: [] })
})
