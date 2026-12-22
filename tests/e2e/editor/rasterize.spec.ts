import { expect, test } from '@playwright/test'

import { box } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { useEditor } from '#tests/helpers/editor/session'
import { openAppMenu } from '#tests/helpers/menu'

const editor = useEditor('/')

test('Rasterize Selection turns the selection into one image layer, and undo brings the layers back', async () => {
  const fills = [solidPaint(1, 0, 0)]
  const { Square, Dot } = await editor.arrange([
    { ...box('Square', 80, 60, 200, 200), fills },
    { type: 'ELLIPSE', name: 'Dot', x: 300, y: 220, width: 40, height: 40, fills }
  ])
  await editor.select(Square, Dot)
  // Rasterize has no shortcut, as in Figma: Cmd+E flattens.
  const menu = await openAppMenu(editor.page, 'Object')
  await menu.getByRole('menuitem', { name: 'Rasterize Selection' }).click()

  await expect
    .poll(() => editor.layers())
    .toMatchObject([{ name: 'Image', width: 140, fills: [{ type: 'IMAGE' }] }])

  await editor.press('Mod+z')
  await expect.poll(async () => (await editor.layers()).map(({ id }) => id)).toEqual([Square, Dot])
})
