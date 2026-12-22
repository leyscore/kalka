import { expect, test } from '@playwright/test'

import { useEditor } from '#tests/helpers/editor/session'
import { TextDesk, textLayer } from '#tests/helpers/editor/text'

const editor = useEditor('/')
const desk = new TextDesk(editor)

test('pressing T activates text tool', async () => {
  await editor.press('t')
  expect((await editor.view()).tool).toBe('TEXT')
})

test('clicking with text tool creates a text node', async () => {
  await editor.press('t')
  await editor.click(200, 200)
  await editor.canvas.waitForTextEditor()
  await editor.page.keyboard.type('Hello')
  await expect.poll(async () => (await desk.openText())?.text).toBe('Hello')

  await editor.press('Escape')
  await desk.expectClosed()
  expect(await editor.layers()).toMatchObject([
    // A clicked text is as wide as its words, in the font a new text gets.
    { type: 'TEXT', text: 'Hello', textAutoResize: 'WIDTH_AND_HEIGHT', fontFamily: 'Inter' }
  ])
  const written = await editor.selected()
  expect(written.fontSize).toBeGreaterThan(0)
  expect(written.width).toBeGreaterThan(written.fontSize)
})

test('typography section appears for text node', async () => {
  await editor.arrange([
    textLayer('Hello', { fontSize: 18 }),
    { type: 'RECTANGLE', name: 'Box', x: 400, y: 200, width: 80, height: 80 }
  ])
  await editor.click(440, 240)
  await expect(desk.typography).toBeHidden()
  await editor.click(210, 212)
  await expect(desk.typography).toBeVisible()
})

test('dragging with the text tool creates a fixed-width text box', async () => {
  const box = await editor.draw('t', 300, 120, 220, 120)

  expect(box).toMatchObject({ type: 'TEXT', textAutoResize: 'NONE' })
  expect(box.width).toBeCloseTo(220)
  expect(box.height).toBeCloseTo(120)
  await desk.expectOpen(box.id)
})

test('undo removes text node', async () => {
  await editor.press('t')
  await editor.click(200, 200)
  await editor.canvas.waitForTextEditor()
  await editor.page.keyboard.type('Hello')
  await editor.press('Escape')
  await desk.expectClosed()
  expect(await editor.layers()).toHaveLength(1)

  // The words, then the layer they were typed in.
  await editor.press('Mod+z', 'Mod+z')
  await expect.poll(() => editor.layers()).toEqual([])
})

test('Enter key opens text editing and selects all without erasing', async () => {
  const words = 'Keep this text'
  const { [words]: id } = await editor.arrange([textLayer(words)])
  await editor.select(id)
  await editor.press('Enter')
  await desk.expectOpen(id)
  expect(await desk.openText()).toEqual({ id, text: words })

  // All of it is selected: the first letter typed takes its place.
  await editor.page.keyboard.type('New')
  await expect.poll(() => desk.openText()).toEqual({ id, text: 'New' })
})
