import { expect, test } from '@playwright/test'

import { pointAt, whileDragging } from '#tests/helpers/editor/gesture'
import { box, place } from '#tests/helpers/editor/layout'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor()

test.afterEach(async () => {
  await editor.page.keyboard.up('Alt')
})

async function boxOf(id: string) {
  const { x, y, width, height } = await editor.layer(id)
  return { x, y, width, height }
}

test('Option held before the press resizes an artboard around its center, in one undo step', async () => {
  const { Card } = await editor.arrange([
    {
      type: 'FRAME',
      name: 'Card',
      ...place(200, 200, 200, 100),
      holds: [{ ...box('Pinned', 40, 20, 150, 10), horizontalConstraint: 'MAX' }]
    }
  ])
  await editor.select(Card)
  await editor.page.keyboard.down('Alt')
  await whileDragging(editor, { x: 400, y: 250 }, { x: 420, y: 250 }, () =>
    expect.poll(() => boxOf(Card)).toEqual(place(180, 200, 240, 100))
  )
  await editor.page.keyboard.up('Alt')

  expect(await boxOf(Card)).toEqual(place(180, 200, 240, 100))
  expect(await editor.layers()).toHaveLength(1)
  await editor.press('Mod+z')
  await expect.poll(() => boxOf(Card)).toEqual(place(200, 200, 200, 100))
})

test('Option pressed or let go of during the drag counts from the next move', async () => {
  const { Tile } = await editor.arrange([box('Tile', 200, 100, 200, 200)])
  await editor.select(Tile)
  await whileDragging(editor, { x: 400, y: 300 }, { x: 420, y: 310 }, async () => {
    await expect.poll(() => boxOf(Tile)).toEqual(place(200, 200, 220, 110))

    await editor.page.keyboard.down('Alt')
    await pointAt(editor, { x: 430, y: 320 })
    await expect.poll(() => boxOf(Tile)).toEqual(place(170, 180, 260, 140))

    await editor.page.keyboard.up('Alt')
    await pointAt(editor, { x: 420, y: 310 })
    await expect.poll(() => boxOf(Tile)).toEqual(place(200, 200, 220, 110))
  })
})

test('a turned layer grows both ways along its own axes', async () => {
  const { Tile } = await editor.arrange([{ ...box('Tile', 200, 100, 200, 200), rotation: 90 }])
  await editor.select(Tile)
  await editor.page.keyboard.down('Alt')
  // Turned a quarter, its right edge is at the bottom.
  await whileDragging(editor, { x: 300, y: 350 }, { x: 300, y: 370 }, () =>
    expect.poll(async () => Math.round((await boxOf(Tile)).width)).toBe(240)
  )
  const { x, y, height } = await boxOf(Tile)
  expect(x).toBeCloseTo(180, 6)
  expect(y).toBeCloseTo(200, 6)
  expect(height).toBeCloseTo(100, 6)
})
