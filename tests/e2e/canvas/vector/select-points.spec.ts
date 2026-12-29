import { expect, test } from '@playwright/test'

import { pointAt, whileDragging } from '#tests/helpers/editor/gesture'
import { box } from '#tests/helpers/editor/layout'
import { useEditor, type Point } from '#tests/helpers/editor/session'
import { editorStore } from '#tests/helpers/editor/store'
import { outline } from '#tests/helpers/vector-network'

const editor = useEditor('/?test&no-chrome&no-rulers')

/** The points of the open path and the selected ones, the box, and the selected layers. */
async function seen() {
  const store = await editorStore(editor.page)
  const found = await store.evaluate(({ state }) => {
    const { nodeEditState: path, marquee, selectedIds } = state
    return {
      points: path?.vertices.map(({ x, y }) => ({ x, y })) ?? null,
      selected: path && [...path.selectedVertexIndices].sort(),
      marquee: marquee && { ...marquee },
      layers: [...selectedIds]
    }
  })
  await store.dispose()
  return found
}

const square = {
  ...box('Square', 100, 100, 200, 200),
  type: 'VECTOR' as const,
  vectorNetwork: outline(
    [
      [0, 0],
      [100, 0],
      [100, 100],
      [0, 100]
    ],
    true
  )
}

async function openPath(id: string) {
  await editor.select(id)
  await editor.press('Enter')
  await expect.poll(async () => (await seen()).points).toHaveLength(4)
}

/** Two corners around points of the open path, some way off them. */
async function around(...indexes: number[]): Promise<[Point, Point]> {
  const points = (await seen()).points ?? []
  const [xs, ys] = (['x', 'y'] as const).map((axis) => indexes.map((index) => points[index][axis]))
  return [
    { x: Math.min(...xs) - 15, y: Math.min(...ys) - 15 },
    { x: Math.max(...xs) + 15, y: Math.max(...ys) + 15 }
  ]
}

test('a box drawn from an empty spot selects points, which then move together', async () => {
  const { Square } = await editor.arrange([square])
  await openPath(Square)
  const before = await editor.layer(Square)
  const [from, to] = await around(0, 1)

  const during = await whileDragging(editor, from, to, seen)
  expect(during).toMatchObject({ selected: [0, 1], layers: [Square] })
  expect(during.marquee).toEqual({ ...from, width: to.x - from.x, height: to.y - from.y })

  const after = await seen()
  expect(after).toMatchObject({ selected: [0, 1], marquee: null, layers: [Square] })
  expect(after.points).toEqual(during.points)
  expect((await editor.layer(Square)).vectorNetwork).toEqual(before.vectorNetwork)

  await editor.drag({ x: 200, y: 200 }, { x: 200, y: 160 })
  expect((await seen()).points?.map(({ y }) => y)).toEqual([160, 160, 300, 300])
})

test('Shift adds the points in the box to the selected ones', async () => {
  const { Square } = await editor.arrange([square])
  await openPath(Square)
  await editor.click(200, 300)
  expect((await seen()).selected).toEqual([3])
  await editor.page.keyboard.down('Shift')
  await editor.drag(...(await around(0, 1)))
  await editor.page.keyboard.up('Shift')
  expect((await seen()).selected).toEqual([0, 1, 3])
})

test('in a turned frame, a box drawn backwards takes the points where they show', async () => {
  const { Square } = await editor.arrange([
    {
      ...box('Frame', 400, 300, 300, 200),
      type: 'FRAME',
      rotation: 30,
      holds: [{ ...square, x: 150, y: 100 }]
    }
  ])
  await openPath(Square)
  await editor.lookAt({ zoom: 0.5 })
  const [topLeft, bottomRight] = await around(1, 2)
  await editor.drag(bottomRight, topLeft)
  expect((await seen()).selected).toEqual([1, 2])
})

test('Escape during the drag brings the selected points back', async () => {
  const { Square } = await editor.arrange([square])
  await openPath(Square)
  await editor.click(200, 300)
  const [from, to] = await around(0, 1)
  const escaped = await whileDragging(editor, from, to, async () => {
    const during = await seen()
    await editor.press('Escape')
    return { during, after: await seen() }
  })
  expect(escaped.during.selected).toEqual([0, 1])
  expect(escaped.after).toMatchObject({ selected: [3], marquee: null })
  expect(await seen()).toMatchObject({ selected: [3], marquee: null })
  await editor.press('Escape')
  await expect.poll(async () => (await seen()).points).toBeNull()
})

test('Escape between a press and its release keeps the path, and the next one leaves it', async () => {
  const { Square } = await editor.arrange([square])
  await openPath(Square)
  await editor.click(200, 300)
  const [emptySpot] = await around(0)
  await pointAt(editor, emptySpot)
  await editor.page.mouse.down()
  await editor.press('Escape')
  await editor.page.mouse.up()
  await editor.canvas.waitForRender()
  expect(await seen()).toMatchObject({ selected: [3], marquee: null, layers: [Square] })
  await editor.press('Escape')
  await expect.poll(async () => (await seen()).points).toBeNull()
})

test('Escape leaves the path after the middle button took over from the box', async () => {
  const { Square } = await editor.arrange([square])
  await openPath(Square)
  const [from, to] = await around(0, 1)
  await whileDragging(editor, from, to, async () => {
    await editor.page.mouse.down({ button: 'middle' })
    await editor.page.mouse.up({ button: 'middle' })
  })
  const after = await seen()
  expect(after.points).toHaveLength(4)
  expect(after.marquee).toBeNull()
  await editor.press('Escape')
  await expect.poll(async () => (await seen()).points).toBeNull()
})

test('a click on an empty spot leaves the path', async () => {
  const { Square } = await editor.arrange([square])
  await openPath(Square)
  const [emptySpot] = await around(0)
  await editor.click(emptySpot.x, emptySpot.y)
  await expect.poll(async () => (await seen()).points).toBeNull()
  expect(await editor.selection()).toEqual([Square])
})

test('a layer deleted under the box takes the box with it', async () => {
  const { Square } = await editor.arrange([square])
  await openPath(Square)
  const [from, to] = await around(0, 1)
  await whileDragging(editor, from, to, async () => {
    expect((await seen()).marquee).not.toBeNull()
    await editor.page.evaluate((id) => window.kalka?.getStore?.()?.graph.deleteNode(id), Square)
    await pointAt(editor, { x: to.x + 20, y: to.y + 20 }, 3)
    expect(await seen()).toMatchObject({ points: null, marquee: null })
  })
  expect((await seen()).marquee).toBeNull()
})
