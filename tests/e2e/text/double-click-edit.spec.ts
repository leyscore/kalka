import { expect, test } from '@playwright/test'

import { place } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { useEditor } from '#tests/helpers/editor/session'
import { TextDesk, textLayer } from '#tests/helpers/editor/text'

const editor = useEditor('/')
const desk = new TextDesk(editor)

test('double-clicking top-level text enters text edit mode', async () => {
  const { Hello } = await editor.arrange([textLayer('Hello', { fontSize: 18 })])
  expect(await desk.openText()).toBeNull()

  await editor.doubleClick(215, 212)
  await desk.expectOpen(Hello)
})

test('single-clicking another text switches text edit target', async () => {
  const labels = await editor.arrange([
    textLayer('First label', { fontSize: 18 }),
    textLayer('Second label', { fontSize: 18, y: 250 })
  ])
  await editor.doubleClick(245, 215)
  await desk.expectOpen(labels['First label'])

  await editor.click(250, 265)
  await desk.expectOpen(labels['Second label'])
})

test('double-click drill enters nested text edit mode', async () => {
  const { Label } = await editor.arrange([
    {
      type: 'FRAME',
      name: 'Card',
      ...place(100, 100, 220, 120),
      fills: [solidPaint(1, 1, 1)],
      holds: [textLayer('Label', { x: 20, y: 20, fontSize: 18 })]
    }
  ])
  await editor.doubleClick(125, 132)

  await desk.expectOpen(Label)
  expect(await editor.selection()).toEqual([Label])
})
