import { expect, test } from '@playwright/test'

import { FontDesk, type FontFamily } from '#tests/helpers/editor/fonts'
import { solidPaint } from '#tests/helpers/editor/paint'
import type { LayerPlan } from '#tests/helpers/editor/session'

/** One file that draws every weight, as SF Pro and other installed fonts do. */
const FAMILY: FontFamily = 'Inter Variable'
const STYLES = { Regular: 400, Medium: 500, SemiBold: 600, Bold: 700 }

test('a variable font draws each style at its weight, unless the text sets another', async ({
  page
}) => {
  const line = (name: string, fontWeight: number, index: number): LayerPlan => ({
    type: 'TEXT',
    name,
    text: `${name} — Buttons`,
    fontFamily: FAMILY,
    fontWeight,
    fontSize: 32,
    textAutoResize: 'NONE',
    fills: [solidPaint(0.04, 0.06, 0.12)],
    x: 40,
    y: 40 + index * 56,
    width: 520,
    height: 44
  })
  const lines = Object.entries(STYLES).map(([style, weight], index) =>
    line(`${style} ${weight}`, weight, index)
  )
  const lighter = {
    ...line('Bold, explicit wght 300', STYLES.Bold, lines.length),
    fontVariations: [{ axis: 'wght', value: 300 }]
  }
  const fonts = await FontDesk.open(page)
  await fonts.bring(FAMILY, Object.keys(STYLES))

  const ids = Object.values(await fonts.editor.arrange([...lines, lighter]))
  await fonts.load(ids)

  for (const id of ids) expect(await fonts.readiness(id)).toBe('ready')
  expect(await fonts.picture(ids)).toMatchSnapshot('variable-font-weights.png')
})
