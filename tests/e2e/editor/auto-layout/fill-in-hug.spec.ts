import { expect, test } from '@playwright/test'

import { box, evenPadding, place } from '#tests/helpers/editor/layout'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/')

async function fillWidth(id: string) {
  await editor.select(id)
  await editor.page.getByRole('combobox', { name: 'Width' }).first().click()
  await editor.page.getByRole('option', { name: 'Fill', exact: true }).click()
  await editor.canvas.waitForRender()
}

test('a layer set to fill a parent that hugs it turns the parent fixed, and stays visible', async () => {
  const hug = { primaryAxisSizing: 'HUG', counterAxisSizing: 'HUG' } as const
  const { Card, Row, Middle } = await editor.arrange([
    {
      type: 'FRAME',
      name: 'Card',
      ...place(100, 100, 400, 300),
      itemSpacing: 16,
      ...evenPadding(20),
      ...hug,
      layoutMode: 'VERTICAL',
      holds: [
        box('Banner', 360, 60),
        {
          type: 'FRAME',
          name: 'Row',
          ...place(0, 0, 260, 40),
          itemSpacing: 10,
          ...hug,
          layoutMode: 'HORIZONTAL',
          holds: [box('Start', 80, 40), box('Middle', 80, 40), box('End', 80, 40)]
        }
      ]
    }
  ])
  await fillWidth(Middle)
  await fillWidth(Row)
  expect((await editor.layer(Card)).counterAxisSizing).toBe('FIXED')

  // One more layer lays the card out again: neither the card nor the filled layer collapses.
  await editor.page.evaluate(
    (id) => window.kalka?.getStore?.()?.createShape('RECTANGLE', 0, 0, 40, 20, id, 'Note'),
    Card
  )
  await editor.canvas.waitForRender()
  expect((await editor.layer(Card)).width).toBe(400)
  expect((await editor.layer(Middle)).width).toBeGreaterThan(80)
})
