import { expect, test } from '@playwright/test'

import { evenPadding, place } from '#tests/helpers/editor/layout'
import { useEditor, type LayerPlan } from '#tests/helpers/editor/session'
import { textLayer } from '#tests/helpers/editor/text'

const editor = useEditor('/')
let ids: Record<string, string> = {}

/** A row of two instances, 20 apart, with the text inside the second one selected. */
test.beforeEach(async () => {
  const item = (name: string, x: number): LayerPlan => ({
    type: 'INSTANCE',
    name,
    ...place(x, 10, 120, 60),
    holds: [textLayer(`${name} label`, { x: 8, y: 8, width: 80, height: 24 })]
  })
  ids = await editor.arrange([
    {
      type: 'FRAME',
      name: 'Row',
      ...place(100, 100, 360, 80),
      layoutMode: 'HORIZONTAL',
      itemSpacing: 20,
      ...evenPadding(10),
      holds: [item('First', 10), item('Second', 150)]
    }
  ])
  await editor.select(ids['Second label'])
})

const order = async () => (await editor.layer(ids.Row)).childIds

test('dragging selected nested instance content reorders its auto-layout item', async () => {
  expect(await order()).toEqual([ids.First, ids.Second])
  await editor.drag({ x: 270, y: 128 }, { x: 130, y: 128 }, 12)
  expect(await order()).toEqual([ids.Second, ids.First])
})

test('auto-layout drag does not show an insert indicator before order changes', async () => {
  const marker = () =>
    editor.page.evaluate(() => window.kalka?.getStore?.()?.state.layoutInsertIndicator ?? null)
  const { mouse } = editor.page
  const { x, y } = await editor.spot(270, 128)
  await mouse.move(x, y)
  await mouse.down()

  await mouse.move(x - 5, y, { steps: 3 })
  await editor.canvas.waitForRender()
  expect(await marker()).toBeNull()

  // Past the first item the marker shows, and it goes when the layer comes back.
  await mouse.move(x - 140, y, { steps: 12 })
  await expect.poll(marker).not.toBeNull()
  await mouse.move(x - 5, y, { steps: 12 })
  await expect.poll(marker).toBeNull()
  await mouse.up()
  expect(await order()).toEqual([ids.First, ids.Second])
})
