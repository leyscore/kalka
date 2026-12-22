import { expect, test } from '@playwright/test'

import { OpenDocuments } from '#tests/helpers/editor/documents'
import { answerSaveDialog } from '#tests/helpers/editor/files'
import { box } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { expectPicture } from '#tests/helpers/editor/picture'
import { openEditor } from '#tests/helpers/editor/session'
import { textLayer } from '#tests/helpers/editor/text'

test('a text on two lines still has two once saved and opened again (#914)', async ({ page }) => {
  const editor = await openEditor(page, '/?test&no-chrome&no-rulers')
  await editor.arrange([
    {
      ...box('Card', 260, 52),
      type: 'FRAME',
      fills: [solidPaint(1, 1, 1)],
      holds: [
        textLayer('A sentence long enough that it has to wrap onto a second line.', {
          name: 'Message',
          x: 10,
          y: 10,
          width: 230,
          height: 32,
          fontFamily: 'Inter',
          fontSize: 13,
          lineHeight: 16,
          textAutoResize: 'HEIGHT',
          fills: [solidPaint(0.1, 0.1, 0.1)]
        })
      ]
    }
  ])

  await answerSaveDialog(page, 'Card.fig')
  await page.evaluate(async () => {
    const store = window.kalka?.getStore?.()
    await store?.saveFigFileAs()
    const folder = await navigator.storage.getDirectory()
    const saved = await (await folder.getFileHandle('Card.fig')).getFile()
    if (saved.size === 0) throw new Error('Nothing was saved')
    await store?.openFigFile(saved)
  })
  await new OpenDocuments(page).untilReady()

  const lines = await page.evaluate(() => {
    const layers = window.kalka?.getStore?.()?.graph.getAllNodes() ?? []
    const message = [...layers].find(({ name }) => name === 'Message')
    return new Set(message?.derivedTextGlyphs?.map(({ y }) => y)).size
  })
  expect(lines).toBe(2)
  await editor.canvas.waitForRender()
  await expectPicture(editor, 'reopened-wrapped-text')
  editor.expectNoCrash()
})
