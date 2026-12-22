import { expect, test } from '@playwright/test'

import { ClipboardDesk } from '#tests/helpers/editor/clipboard'
import { solidPaint } from '#tests/helpers/editor/paint'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/')
const clipboard = new ClipboardDesk(editor)

test.beforeAll(() => clipboard.allow())

test('copy + paste duplicates a shape, and selects the copy', async () => {
  const original = await editor.draw('r', 100, 100, 120, 80)
  await clipboard.copy()
  await clipboard.paste()

  const [below, above, ...more] = await editor.layers()
  expect(more).toEqual([])
  expect(below.id).toBe(original.id)
  expect(above).toMatchObject({ name: original.name, type: 'RECTANGLE', width: 120, height: 80 })
  expect(await editor.selection()).toEqual([above.id])
})

test('⌘D duplicates in place', async () => {
  const original = await editor.draw('r', 200, 200, 100, 80)
  await editor.press('Mod+d')

  await expect.poll(async () => (await editor.layers()).length).toBe(2)
  const copy = await editor.selected()
  expect(copy.id).not.toBe(original.id)
  expect(copy).toMatchObject({ width: original.width, height: original.height })
})

test('duplicate preserves fills', async () => {
  const blue = solidPaint(0, 0.5, 1)
  const { Tile } = await editor.arrange([
    { type: 'RECTANGLE', name: 'Tile', x: 100, y: 100, width: 60, height: 60, fills: [blue] }
  ])
  await editor.select(Tile)
  await editor.press('Mod+d')

  await expect.poll(() => editor.selection()).not.toEqual([Tile])
  expect((await editor.selected()).fills).toMatchObject([blue])
})

test('cut removes original, and paste brings it back', async () => {
  const original = await editor.draw('r', 100, 100, 80, 60)
  await clipboard.cut()
  await expect.poll(() => editor.layers()).toEqual([])

  await clipboard.paste()
  expect(await editor.layers()).toMatchObject([{ name: original.name, width: 80, height: 60 }])
})

test('multiple duplicates can all be undone', async () => {
  const original = await editor.draw('r', 100, 100, 80, 60)
  const count = async () => (await editor.layers()).length
  for (const expected of [2, 3, 4]) {
    await editor.press('Mod+d')
    await expect.poll(count).toBe(expected)
  }
  for (const expected of [3, 2, 1]) {
    await editor.press('Mod+z')
    await expect.poll(count).toBe(expected)
  }
  expect((await editor.layers())[0].id).toBe(original.id)
})

test('multi-select duplicate creates copies of all', async () => {
  await editor.draw('r', 100, 100, 60, 60)
  await editor.draw('r', 200, 100, 60, 60)
  await editor.press('Mod+a')
  const originals = await editor.selection()
  expect(originals).toHaveLength(2)

  await editor.press('Mod+d')
  await expect.poll(async () => (await editor.layers()).length).toBe(4)
  const copies = await editor.selection()
  expect(copies).toHaveLength(2)
  expect(new Set([...originals, ...copies]).size).toBe(4)
})
