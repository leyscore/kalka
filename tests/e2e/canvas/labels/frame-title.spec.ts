import { expect, test } from '@playwright/test'

import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/?test&no-chrome&no-rulers')

test('a frame that took another one in is picked and moved by its name', async () => {
  const outer = await editor.draw('f', 100, 100, 400, 350)
  const inner = await editor.draw('f', 650, 100, 150, 150)
  await editor.press('v')
  await editor.drag({ x: 725, y: 175 }, { x: 300, y: 280 })
  expect((await editor.layers()).map(({ id }) => id)).toEqual([outer.id])
  expect((await editor.layer(inner.id)).parentId).toBe(outer.id)
  await editor.press('Escape', 'Escape')
  expect(await editor.selection()).toEqual([])

  // Holding a frame, its body is background, as in Figma. Its name stands over its corner.
  const name = { x: outer.x + 6, y: outer.y - 13 }
  await editor.click(name.x, name.y)
  await expect.poll(() => editor.selection()).toEqual([outer.id])

  await editor.press('Escape')
  await editor.drag(name, { x: name.x + 80, y: name.y + 40 })
  const moved = await editor.layer(outer.id)
  expect(moved.x).toBeCloseTo(outer.x + 80, 0)
  expect(moved.y).toBeCloseTo(outer.y + 40, 0)
})
