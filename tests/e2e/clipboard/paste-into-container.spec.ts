import { expect, test } from '@playwright/test'

import { ClipboardDesk } from '#tests/helpers/editor/clipboard'
import { box, place } from '#tests/helpers/editor/layout'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/')
const clipboard = new ClipboardDesk(editor)
let ids: Record<string, string> = {}

test.beforeAll(() => clipboard.allow())

/** A frame holding one layer, and a loose tile that is on the clipboard. */
test.beforeEach(async () => {
  ids = await editor.arrange([
    {
      type: 'FRAME',
      name: 'Container',
      ...place(50, 50, 300, 200),
      holds: [box('Inner', 80, 60, 10, 10)]
    },
    box('Tile', 60, 60, 400, 50)
  ])
  await editor.select(ids.Tile)
  await clipboard.copy()
})

test('paste into selected frame places node as child', async () => {
  await editor.select(ids.Container)
  await clipboard.paste()

  const pasted = await editor.selected()
  expect(pasted).toMatchObject({ name: 'Tile', parentId: ids.Container })
  expect((await editor.layer(ids.Container)).childIds).toEqual([ids.Inner, pasted.id])
})

test('paste with child selected places node as sibling in parent frame', async () => {
  await editor.select(ids.Inner)
  await clipboard.paste()

  const pasted = await editor.selected()
  expect(pasted).toMatchObject({ name: 'Tile', parentId: ids.Container })
  expect((await editor.layer(ids.Inner)).childIds).toEqual([])
})

test('paste with no selection places on page', async () => {
  await editor.press('Escape')
  await expect.poll(() => editor.selection()).toEqual([])
  await clipboard.paste()

  const [page] = await editor.pages()
  expect(await editor.selected()).toMatchObject({ name: 'Tile', parentId: page.id })
  expect((await editor.layer(ids.Container)).childIds).toEqual([ids.Inner])
})
