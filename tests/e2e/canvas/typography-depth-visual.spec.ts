import { expect, test } from '@playwright/test'

import { probeParagraphBuilds } from '#tests/helpers/canvas/text-preparation'
import { box } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { expectPicture } from '#tests/helpers/editor/picture'
import { useEditor } from '#tests/helpers/editor/session'
import { textLayer } from '#tests/helpers/editor/text'

const editor = useEditor('/?test&no-chrome&no-rulers')

/** Three cards of text with a case and a height of their own, over a text cut at two lines. */
async function setCards() {
  const cards = [
    ['uppercase text', 'UPPER', 'TOP'],
    ['centered Title', 'TITLE', 'CENTER'],
    ['bottom text', 'LOWER', 'BOTTOM']
  ] as const
  const ids = await editor.arrange([
    ...cards.flatMap(([text, textCase, textAlignVertical], index) => {
      const x = 70 + index * 240
      return [
        { ...box(`Card ${index + 1}`, 200, 130, x, 90), fills: [solidPaint(0.92, 0.94, 0.98)] },
        textLayer(text, {
          x: x + 12,
          y: 102,
          width: 176,
          height: 106,
          fontSize: 20,
          lineHeight: 36,
          textCase,
          textAlignVertical
        })
      ]
    }),
    { ...box('Note', 300, 80, 70, 270), fills: [solidPaint(0.98, 0.91, 0.82)] },
    textLayer(
      'This paragraph demonstrates a deterministic two-line ending truncation with an ellipsis.',
      {
        x: 82,
        y: 280,
        width: 276,
        height: 60,
        fontSize: 17,
        lineHeight: 22,
        textTruncation: 'ENDING',
        maxLines: 2,
        textAlignHorizontal: 'JUSTIFIED'
      }
    ),
    box('Bystander', 1, 1, -10_000)
  ])
  // A font that arrives later would have the texts shaped again.
  await editor.page.evaluate(
    (layers) => window.kalka?.getStore?.().loadFontsForNodes(layers),
    Object.values(ids)
  )
  await editor.canvas.waitForRender()
  return ids.Bystander
}

/** Moves a layer that is out of sight, as in a drag, so that the canvas draws everything again. */
async function redraw(bystander: string, x: number, { forgetText = false } = {}) {
  await editor.page.evaluate(
    async ({ bystander, x, forgetText }) => {
      const store = window.kalka?.getStore?.()
      // CanvasKit is only there once something asks for it.
      const renderer = await store?.loadCanvasKit()
      if (!store || !renderer) throw new Error('Nothing draws the canvas')
      if (forgetText) renderer.textPreparationCache.clear()
      store.graph.updateNodePreview(bystander, { x })
      store.requestRepaint()
    },
    { bystander, x, forgetText }
  )
  await editor.canvas.waitForRender()
  return editor.canvas.screenshotCanvasRegion()
}

test('text has its case, its place in the box and its last line cut short', async () => {
  await setCards()
  await expectPicture(editor, 'typography-depth')
})

test('text already shaped is drawn again as it was, without shaping it anew', async () => {
  const bystander = await setCards()
  const shaping = await probeParagraphBuilds(editor.page)
  const shaped = () => shaping.evaluate((probe) => probe.count())
  try {
    const shapedAnew = await redraw(bystander, -10_004, { forgetText: true })
    // What was forgotten is shaped behind the screen, a little later on a busy machine.
    await expect.poll(shaped).toBeGreaterThan(0)
    const once = await shaped()

    for (const x of [-10_001, -10_002, -10_003]) {
      expect((await redraw(bystander, x)).equals(shapedAnew)).toBe(true)
    }
    expect(await shaped()).toBe(once)
  } finally {
    await shaping.evaluate((probe) => probe.restore())
    await shaping.dispose()
  }
})
