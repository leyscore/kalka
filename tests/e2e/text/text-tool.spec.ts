import { expect, test } from '@playwright/test'

import { useEditor } from '#tests/helpers/editor/session'
import { TextDesk } from '#tests/helpers/editor/text'

const editor = useEditor('/?test&no-chrome&no-rulers')
const desk = new TextDesk(editor)

/** Clicks with the text tool and types at once, or first waits until the new text is open. */
async function writeAt(x: number, y: number, words: string, { patiently = true } = {}) {
  await editor.press('t')
  await editor.click(x, y)
  if (patiently) await editor.canvas.waitForTextEditor()
  await editor.page.keyboard.type(words)
}

const written = async () => (await desk.openText())?.text
const width = async () => (await editor.layers())[0]?.width ?? 0

// A click with no pause between press and release, as a trackpad tap sends, ends before the new
// layer's artboard has loaded; the edit must still open on it.
test('a quick click with the text tool opens the new text for typing', async () => {
  await writeAt(300, 300, 'abc')
  await expect.poll(written).toBe('abc')
})

// The new text's artboard loads after the click; keys pressed meanwhile must reach the text, and
// none may pick a tool ("o" is the ellipse, "h" the hand).
test('keys typed right after the click land in the new text', async () => {
  await writeAt(300, 300, 'Hello', { patiently: false })
  await expect.poll(written).toBe('Hello')
  expect((await editor.view()).tool).toBe('SELECT')
})

test('text made on the page outside any frame is measured as it is typed', async () => {
  await writeAt(300, 300, 'Hello')
  await expect.poll(width).toBeGreaterThan(1)

  await editor.press('Escape')
  await desk.expectClosed()
  expect(await editor.layers()).toMatchObject([{ type: 'TEXT', text: 'Hello' }])
  expect(await width()).toBeGreaterThan(1)
})

test('Escape right after a click with the text tool leaves no empty text', async () => {
  for (const patiently of [false, true]) {
    await writeAt(300, 300, '', { patiently })
    await editor.press('Escape')
    await desk.expectClosed()
    await expect.poll(() => editor.layers()).toEqual([])
  }
})

// A panel change, such as the font size typed while the text is still being edited, shows at once.
test('the text being edited takes a new font size', async () => {
  await writeAt(300, 300, 'Hello')
  await expect.poll(width).toBeGreaterThan(1)
  const before = await width()

  await editor.page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const id = store?.state.editingTextId
    if (store && id) store.updateNodeWithUndo(id, { fontSize: 48 })
  })
  await expect.poll(width).toBeGreaterThan(before * 2)
  expect(await written()).toBe('Hello')
})
