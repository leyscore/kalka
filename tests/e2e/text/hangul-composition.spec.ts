import { expect, test } from '@playwright/test'

import { useEditor } from '#tests/helpers/editor/session'
import { TextDesk, textLayer } from '#tests/helpers/editor/text'

const editor = useEditor('/?test&no-chrome&no-rulers')
const desk = new TextDesk(editor)

/** Opens an empty line to write in. */
async function openBlankLine() {
  const { line } = await editor.arrange([
    textLayer('', { name: 'line', x: 120, y: 120, width: 280, height: 36, fontSize: 32 })
  ])
  await editor.select(line)
  // An empty text has nothing to click or select, so the edit starts as a new text's does.
  await editor.page.evaluate((id) => window.kalka?.getStore?.()?.startTextEditing(id), line)
  await desk.expectOpen(line)
  return line
}

test('Hangul text input commits', async () => {
  const line = await openBlankLine()
  await editor.page.keyboard.insertText('환경설정')
  await editor.click(20, 20)

  await desk.expectClosed()
  const written = await editor.layer(line)
  expect(written.text).toBe('환경설정')
  expect(written.height).toBeGreaterThan(0)
})

// The browser's own input method composes in the layer's element. The DevTools protocol drives it
// one syllable at a time, as a Korean keyboard does.
test('Hangul composition updates the layer before the IME commits', async () => {
  const line = await openBlankLine()
  const keyboard = await editor.page.context().newCDPSession(editor.page)
  for (const syllable of ['ㅎ', '하', '한']) {
    const caret = syllable.length
    await keyboard.send('Input.imeSetComposition', {
      text: syllable,
      selectionStart: caret,
      selectionEnd: caret
    })
    await expect.poll(() => desk.openText()).toEqual({ id: line, text: syllable })
  }
  await keyboard.send('Input.insertText', { text: '한' })
  await keyboard.detach()
  await expect.poll(() => desk.openText()).toEqual({ id: line, text: '한' })

  await editor.click(20, 20)
  await desk.expectClosed()
  expect((await editor.layer(line)).text).toBe('한')
})
