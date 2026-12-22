import { expect, test } from '@playwright/test'

import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/?test&no-chrome&no-rulers')

for (const [name, key, type] of [
  ['rectangle', 'r', 'RECTANGLE'],
  ['ellipse', 'o', 'ELLIPSE']
] as const) {
  test(`draw ${name}`, async () => {
    expect(await editor.layers()).toEqual([])
    await editor.draw(key, 100, 100, 200, 150)
    expect(await editor.layers()).toMatchObject([{ type, x: 100, y: 100, width: 200, height: 150 }])
  })
}

test('draw rectangle then move it', async () => {
  await editor.draw('r', 100, 100, 200, 150)
  await editor.press('v')
  await editor.drag({ x: 200, y: 175 }, { x: 400, y: 300 })
  expect(await editor.layers()).toMatchObject([{ x: 300, y: 225, width: 200, height: 150 }])
})

test('draw and delete', async () => {
  await editor.draw('r', 100, 100, 200, 150)
  await editor.press('Delete')
  await expect.poll(() => editor.layers()).toEqual([])
})

test('draw and undo', async () => {
  await editor.draw('r', 100, 100, 200, 150)
  await editor.press('Mod+z')
  await expect.poll(() => editor.layers()).toEqual([])
})
