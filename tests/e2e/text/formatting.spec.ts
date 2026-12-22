import { expect, test } from '@playwright/test'

import { useEditor } from '#tests/helpers/editor/session'
import { TextDesk, textLayer } from '#tests/helpers/editor/text'

const editor = useEditor('/')
const desk = new TextDesk(editor)
const WORDS = 'Hello World'

let textId = ''

test.beforeEach(async () => {
  const ids = await editor.arrange([textLayer(WORDS, { fontSize: 18 })])
  textId = ids[WORDS]
  await editor.select(textId)
})

/** The letters selected in the text being edited, as the browser holds them. */
function markedLetters() {
  return editor.page.evaluate(() => {
    for (const frame of document.querySelectorAll('iframe')) {
      const marked = frame.contentDocument?.getSelection()?.toString()
      if (marked) return marked
    }
    return ''
  })
}

test('typography controls use compact labeled anatomy', async () => {
  const controls = {
    button: ['Font family'],
    combobox: ['Font weight', 'Direction', 'Text case', 'Truncation'],
    spinbutton: ['Font size', 'Line height', 'Letter spacing'],
    switch: ['Standard ligatures']
  } as const
  for (const [role, names] of Object.entries(controls)) {
    for (const name of names) {
      await expect(desk.typography.getByRole(role as keyof typeof controls, { name })).toBeVisible()
    }
  }

  const sides = desk.typography.getByRole('group', { name: 'Text alignment' })
  const left = sides.getByRole('button', { name: 'Align left' })
  const center = sides.getByRole('button', { name: 'Align center horizontally' })
  await expect(left).toHaveAttribute('aria-pressed', 'true')
  await center.click()
  await expect(center).toHaveAttribute('aria-pressed', 'true')
  await expect(left).toHaveAttribute('aria-pressed', 'false')
  expect((await editor.layer(textId)).textAlignHorizontal).toBe('CENTER')

  await expect(desk.typography).toHaveScreenshot('typography-panel.png')
})

test('advanced typography controls update case, alignment, truncation, and features', async () => {
  const upDown = desk.typography.getByRole('group', { name: 'Vertical text alignment' })
  await upDown.getByRole('button', { name: 'Align bottom' }).click()
  await desk.choose('Text case', 'Uppercase')
  await desk.choose('Truncation', 'Ending ellipsis')
  await desk.setNumber('Maximum lines', '2')
  await desk.typography.getByRole('switch', { name: 'Standard ligatures' }).click()

  await expect
    .poll(() => editor.layer(textId))
    .toMatchObject({
      textAlignVertical: 'BOTTOM',
      textCase: 'UPPER',
      textTruncation: 'ENDING',
      maxLines: 2,
      fontFeatures: expect.arrayContaining([{ tag: 'LIGA', enabled: false }])
    })
})

test('bold button toggles fontWeight to 700 then back to 400', async () => {
  const bold = editor.page
    .getByRole('toolbar', { name: 'Text formatting' })
    .getByRole('button', { name: /^Bold/ })
  const weight = async () => (await editor.layer(textId)).fontWeight
  expect(await weight()).toBe(400)
  await bold.click()
  await expect.poll(weight).toBe(700)
  await bold.click()
  await expect.poll(weight).toBe(400)
})

test('Cmd+I toggles italic', async () => {
  await desk.open(textId)
  // With only a caret, the shortcut would style what is typed next.
  await editor.press('Mod+a', 'Mod+i', 'Escape')
  await desk.expectClosed()

  const slanted = async () => {
    const { italic, styleRuns } = await editor.layer(textId)
    const letters = styleRuns
      .filter((run) => run.style.italic)
      .reduce((total, run) => total + run.length, 0)
    return italic || letters === WORDS.length
  }
  expect(await slanted()).toBe(true)

  await desk.open(textId)
  await editor.press('Mod+a', 'Mod+i', 'Escape')
  await desk.expectClosed()
  expect(await slanted()).toBe(false)
})

test('double-click word select changes canvas screenshot', async () => {
  await editor.press('Escape')
  const asleep = await editor.canvas.screenshotCanvas()

  await editor.doubleClick(212, 212)
  await desk.expectOpen(textId)
  await expect.poll(async () => (await markedLetters()).length).toBeGreaterThan(0)
  const marked = await editor.canvas.screenshotCanvas()
  expect(marked.equals(asleep)).toBe(false)
})

test('Alt+ArrowRight word navigation stays in text edit mode', async () => {
  await desk.open(textId)
  await editor.press('Home', 'Alt+ArrowRight')
  expect((await desk.openText())?.id).toBe(textId)
})
