import { test } from '@playwright/test'

import { box } from '#tests/helpers/editor/layout'
import { gradientPaint, solidPaint } from '#tests/helpers/editor/paint'
import { expectPicture } from '#tests/helpers/editor/picture'
import { useEditor, type LayerPlan } from '#tests/helpers/editor/session'
import { textLayer } from '#tests/helpers/editor/text'

const editor = useEditor('/?test&no-chrome&no-rulers')

const INK = solidPaint(0.08, 0.1, 0.18)

/** Sets texts on a pale sheet, whose name shows above it, and waits for the fonts they are written in. */
async function setOnSheet(title: string, texts: LayerPlan[]) {
  const sheet: LayerPlan = {
    ...box(title, 660, 220, 64, 56),
    type: 'FRAME',
    cornerRadius: 22,
    fills: [solidPaint(0.96, 0.97, 0.99)]
  }
  const ids = await editor.arrange([sheet, ...texts])
  await editor.page.evaluate(async (layers) => {
    const store = window.kalka?.getStore?.()
    await store?.loadFontsForNodes(layers)
    store?.requestRender()
  }, Object.values(ids))
  await editor.canvas.waitForRender()
}

test('a title filled with a gradient is set as the plain text under it', async () => {
  await setOnSheet('Complex text fill visual backdrop', [
    textLayer('OPEN', {
      x: 96,
      y: 88,
      width: 560,
      height: 96,
      fontFamily: 'Inter',
      fontSize: 88,
      fontWeight: 700,
      textAutoResize: 'NONE',
      fills: [
        gradientPaint('GRADIENT_LINEAR', [0.23, 0.51, 0.96], [0.08, 0.73, 0.73], [0.58, 0.27, 0.95])
      ]
    }),
    textLayer('solid text remains paragraph-rendered', {
      x: 100,
      y: 188,
      width: 520,
      height: 34,
      fontFamily: 'Inter',
      fontSize: 24,
      fontWeight: 500,
      textAutoResize: 'HEIGHT',
      fills: [INK]
    })
  ])
  await expectPicture(editor, 'complex-text-fills-as-outlines')
})

test('underlines have their own shape and color, and fonts their optional letters', async () => {
  const row = (text: string, y: number, details: Partial<LayerPlan>) =>
    textLayer(text, {
      x: 100,
      y,
      width: 520,
      height: 34,
      fontSize: 24,
      fontWeight: 600,
      textAutoResize: 'HEIGHT',
      fills: [INK],
      ...details
    })
  await setOnSheet('Text decoration visual backdrop', [
    row('Wavy underline in red', 92, {
      textDecoration: 'UNDERLINE',
      textDecorationStyle: 'WAVY',
      textDecorationThickness: 2,
      textDecorationFills: [solidPaint(0.96, 0.26, 0.21)]
    }),
    row('Dotted underline in blue', 142, {
      textDecoration: 'UNDERLINE',
      textDecorationStyle: 'DOTTED',
      textDecorationThickness: 2.5,
      textDecorationFills: [solidPaint(0.23, 0.51, 0.96)]
    }),
    row('OpenType tags: oldstyle 0123456789 + ss01', 192, {
      fontFeatures: [
        { tag: 'ONUM', enabled: true },
        { tag: 'SS01', enabled: true },
        { tag: 'KERN', enabled: false }
      ]
    })
  ])
  await expectPicture(editor, 'text-decoration-styles-and-opentype-features')
})
