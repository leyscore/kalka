import { expect, test } from '@playwright/test'

import { dropFiles } from '#tests/helpers/editor/documents'
import { drawPatchwork, expectPicture } from '#tests/helpers/editor/picture'
import { useEditor } from '#tests/helpers/editor/session'
import { editorStore } from '#tests/helpers/editor/store'

const editor = useEditor('/?test&no-chrome&no-rulers')

const MARK = `<svg width="40" height="20" viewBox="0 0 40 20">
  <rect width="20" height="20" fill="#f00"/>
  <rect x="20" width="20" height="20" fill="#0c8"/>
</svg>`

test('a drawing and a photo dropped together are placed, selected and undone as one', async () => {
  const photo = await drawPatchwork(editor, [20, 10], [['#00f', 0, 0, 20, 10]])
  const files = [
    { name: 'mark.svg', text: MARK },
    { name: 'photo.png', bytes: photo }
  ]
  expect(await dropFiles(editor.page, files, [300, 200])).toBe(true)

  const names = async () => (await editor.layers()).map(({ name, type }) => `${name}: ${type}`)
  const both = ['mark: FRAME', 'photo: RECTANGLE']
  await expect.poll(names).toEqual(both)
  expect(await editor.selection()).toHaveLength(2)
  const store = await editorStore(editor.page)
  expect(await store.evaluate(({ undo }) => undo.undoLabel)).toBe('Place files')
  await editor.canvas.waitForRender()
  await expectPicture(editor, 'dropped-svg-multicolor')

  await editor.press('Mod+z')
  await expect.poll(names).toEqual([])
  await editor.press('Mod+Shift+z')
  await expect.poll(names).toEqual(both)
})
