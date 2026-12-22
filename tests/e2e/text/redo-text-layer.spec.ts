import { expect, test } from '@playwright/test'

import { useEditor } from '#tests/helpers/editor/session'
import { TextDesk } from '#tests/helpers/editor/text'

const editor = useEditor('/')
const desk = new TextDesk(editor)

test('the canvas still takes clicks after redoing a typed text layer', async () => {
  await editor.draw('f', 60, 60, 300, 300)
  const other = await editor.draw('f', 420, 60, 200, 200)

  await editor.press('t')
  await editor.click(120, 120)
  await editor.canvas.waitForTextEditor()
  await editor.page.keyboard.type('Essai')
  await editor.press('Escape', 'Mod+z', 'Mod+Shift+z')
  await desk.expectClosed()

  await editor.click(130, 128)
  await expect.poll(async () => (await editor.selected()).type).toBe('TEXT')
  await editor.doubleClick(130, 128)
  await editor.press('Escape')
  await desk.expectClosed()

  await editor.click(520, 160)
  await expect.poll(() => editor.selection()).toEqual([other.id])
  await editor.drag({ x: 520, y: 160 }, { x: 560, y: 160 })
  expect((await editor.layer(other.id)).x).toBeGreaterThan(other.x)
})
