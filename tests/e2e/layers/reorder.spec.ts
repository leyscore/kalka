import { expect, test } from '@playwright/test'

import { LayersPanel } from '#tests/helpers/editor/layers-panel'
import { box } from '#tests/helpers/editor/layout'
import { useEditor, type LayerPlan } from '#tests/helpers/editor/session'

// The panels stay as wide as a new person has them.
const editor = useEditor('/')

test('a row dropped on the top edge of another goes in front of it', async () => {
  const ids = await editor.arrange(['A', 'B', 'C'].map((name, at) => box(name, 80, 80, at * 120)))
  const panel = new LayersPanel(editor)
  await expect(panel.rows).toHaveText(['C', 'B', 'A'])

  await panel.carry('C', 'above', 'A', async (over) => {
    const line = over.locator('[data-slot="drop-indicator"]')
    await expect(line).toBeVisible()
    await expect(line).toHaveAttribute('data-drop-position', 'above')
  })

  await expect(panel.rows).toHaveText(['B', 'C', 'A'])
  const order = (await editor.layers()).map(({ id }) => id)
  expect(order).toEqual([ids.A, ids.C, ids.B])
  // A layer that moves must still be painted, along with those it passed.
  for (const id of order) {
    const painted = editor.page
      .frameLocator(`iframe[data-kalka-artboard="${id}"]`)
      .locator(`[data-kalka-id="${id}"]`)
    await expect(painted).toBeAttached()
  }
})

test('a row dropped in the middle of a frame goes inside, and the frame unfolds', async () => {
  const { Frame, Photo } = await editor.arrange([
    { ...box('Frame', 200, 120), type: 'FRAME' },
    box('Photo', 80, 80, 240)
  ])
  const panel = new LayersPanel(editor)

  await panel.carry('Photo', 'inside', 'Frame', async (over) => {
    const outline = over.locator('[data-slot="drop-indicator"]')
    await expect(outline).toBeVisible()
    await expect(outline).toHaveAttribute('data-drop-position', 'child')
  })

  await expect(panel.rows).toHaveText(['Frame', 'Photo'])
  expect((await editor.layer(Frame)).childIds).toEqual([Photo])
})

/** The names of the layers in each of these, back to front. */
async function inside(...parentIds: string[]) {
  const parents = await Promise.all(parentIds.map((id) => editor.layer(id)))
  const children = parents.map(({ childIds }) =>
    Promise.all(childIds.map((id) => editor.layer(id)))
  )
  return (await Promise.all(children)).map((layers) => layers.map(({ name }) => name))
}

test('a selected row takes the whole selection along, in its order, and undo brings it back', async () => {
  const deep = ['V1', 'V2', 'V3', 'V4', 'V5']
  const near = ['V6', 'V7', 'V8', 'V9']
  const boxes = (names: string[], left: number): LayerPlan[] =>
    names.map((name, at) => box(name, 20, 20, left + at * 30, 10 + at * 5))
  const ids = await editor.arrange([
    {
      ...box('Desktop', 500, 400, 100, 50),
      type: 'FRAME',
      holds: [
        {
          ...box('drawing', 200, 100, 40, 60),
          type: 'FRAME',
          holds: [{ ...box('group', 180, 80, 10, 5), type: 'FRAME', holds: boxes(deep, 0) }]
        },
        ...boxes(near, 250)
      ]
    }
  ])
  const mixed = ['V7', 'V3', 'V9', 'V1', 'V6', 'V5', 'V2', 'V8', 'V4'].map((name) => ids[name])
  await editor.select(...mixed)
  const panel = new LayersPanel(editor)
  await expect(panel.chosen).toHaveCount(9)

  await panel.carry('V3', 'inside', 'Desktop')

  const all = [...deep, ...near]
  const holders = [ids.Desktop, ids.group]
  await expect.poll(() => inside(...holders)).toEqual([['drawing', ...all], []])
  expect(await editor.selection()).toEqual(mixed)
  // V1 was 40 + 10 from the left of Desktop, and 60 + 5 + 10 from its top.
  expect(await editor.layer(ids.V1)).toMatchObject({ x: 50, y: 75 })
  expect(await editor.layer(ids.V6)).toMatchObject({ x: 250, y: 10 })

  await editor.press('Mod+z')
  await expect.poll(() => inside(...holders)).toEqual([['drawing', ...near], deep])
  expect(await editor.layer(ids.V1)).toMatchObject({ x: 0, y: 10 })
})

test('a row outside the selection moves alone', async () => {
  const { X, Y } = await editor.arrange(['X', 'Y', 'Z'].map((name) => box(name, 40, 40)))
  await editor.select(X, Y)
  const panel = new LayersPanel(editor)

  await panel.carry('Z', 'below', 'X')

  await expect(panel.rows).toHaveText(['Y', 'X', 'Z'])
  expect(await editor.selection()).toEqual([X, Y])
})

test('a row dropped above its neighbor goes just there', async () => {
  await editor.arrange(['A', 'B', 'C'].map((name) => box(name, 40, 40)))
  const panel = new LayersPanel(editor)

  await panel.carry('A', 'above', 'B')

  await expect(panel.rows).toHaveText(['C', 'A', 'B'])
})

test('the rows that move, and those inside them, take no drop', async () => {
  const { Card, Photo, Loose } = await editor.arrange([
    { ...box('Card', 200, 120), type: 'FRAME', holds: [box('Photo', 60, 60)] },
    box('Between', 40, 40),
    box('Loose', 40, 40)
  ])
  // Selecting what a frame holds unfolds it.
  await editor.select(Photo)
  await editor.select(Card, Loose)
  const panel = new LayersPanel(editor)
  const order = ['Loose', 'Between', 'Card', 'Photo']
  await expect(panel.rows).toHaveText(order)

  // Each drag passes over Between, which would take the drop.
  for (const [name, where, other] of [
    ['Loose', 'inside', 'Card'],
    ['Loose', 'below', 'Photo'],
    ['Card', 'above', 'Loose']
  ] as const) {
    await panel.carry(name, where, other, async () => {
      await expect(editor.page.locator('[data-slot="drop-indicator"]')).toHaveCount(0)
    })
    await expect(panel.rows).toHaveText(order)
  }
})
