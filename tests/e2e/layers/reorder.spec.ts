import { expect, test } from '@playwright/test'

import { LayersPanel } from '#tests/helpers/editor/layers-panel'
import { box } from '#tests/helpers/editor/layout'
import { useEditor } from '#tests/helpers/editor/session'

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
