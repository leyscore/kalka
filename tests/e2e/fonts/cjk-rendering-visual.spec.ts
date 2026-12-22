import { expect, test } from '@playwright/test'

import { FontDesk, type FontFamily } from '#tests/helpers/editor/fonts'
import { solidPaint } from '#tests/helpers/editor/paint'
import type { LayerPlan } from '#tests/helpers/editor/session'

const CHINESE: FontFamily = 'Noto Sans CJK SC'
const ARABIC: FontFamily = 'Noto Naskh Arabic'
const INK = solidPaint(0.04, 0.06, 0.12)
const LABEL_INK = solidPaint(0.25, 0.32, 0.45)

/** One greeting per line: what the script is called, the words, their language and their font. */
const GREETINGS: [string, string, string, FontFamily][] = [
  ['Simplified Chinese', '你好世界', 'zh-Hans', CHINESE],
  ['Traditional Chinese', '繁體中文', 'zh-Hant', CHINESE],
  ['Japanese', '日本語かなカナ', 'ja', CHINESE],
  ['Korean', '안녕하세요', 'ko', CHINESE],
  ['Arabic', 'مرحبا بالعالم', 'ar', ARABIC],
  ['Mixed scripts', 'Kalka · 你好 · مرحبا', 'en', CHINESE]
]

/** A greeting beside the name of its script. Arabic words among others take the Arabic font. */
function greetingLine(
  [script, text, textLanguage, fontFamily]: (typeof GREETINGS)[number],
  line: number
): [LayerPlan, LayerPlan] {
  const y = 70 + line * 62
  const arabic = textLanguage === 'en' ? text.indexOf('مرحبا') : -1
  const label: LayerPlan = {
    type: 'TEXT',
    name: `${script} label`,
    text: script,
    fontFamily: 'Inter',
    fontWeight: 600,
    fontSize: 16,
    fills: [LABEL_INK],
    x: 88,
    y: y + 4,
    width: 220,
    height: 28
  }
  const words: LayerPlan = {
    type: 'TEXT',
    name: script,
    text,
    textLanguage,
    fontFamily,
    fontSize: 30,
    textAutoResize: 'NONE',
    fills: [INK],
    styleRuns:
      arabic < 0
        ? []
        : [
            {
              start: arabic,
              length: text.length - arabic,
              style: { fontFamily: ARABIC, textLanguage: 'ar' }
            }
          ],
    x: 330,
    y,
    width: 430,
    height: 44
  }
  return [label, words]
}

test('greetings in six scripts are held back until their fonts are in, then drawn right', async ({
  page
}) => {
  const fonts = await FontDesk.open(page)
  const ids = await fonts.editor.arrange(GREETINGS.flatMap(greetingLine))
  const greetings = GREETINGS.map(([script]) => ids[script])
  const heldBack = () =>
    fonts.manager.evaluate(
      (manager, all) => all.filter((id) => manager.isNodeBlocked(id)),
      greetings
    )
  await fonts.manager.evaluate(
    (manager, all) => manager.blockNodesUntilFontsResolve(all),
    greetings
  )
  expect(await heldBack()).toEqual(greetings)

  await fonts.bring(CHINESE)
  await fonts.bring(ARABIC)
  await fonts.manager.evaluate(
    (manager, [chinese, arabic]) => {
      manager.setCJKFallbackFamily(chinese)
      manager.setArabicFallbackFamily(arabic)
    },
    [CHINESE, ARABIC]
  )
  await fonts.load(greetings)
  await fonts.manager.evaluate((manager, all) => manager.unblockNodes(all), greetings)
  // Written again, each is measured with the font it now has.
  for (const [script, text] of GREETINGS) await fonts.editor.change(ids[script], { text })

  expect(await heldBack()).toEqual([])
  for (const id of greetings) expect(await fonts.readiness(id)).toBe('ready')
  const everything = (await fonts.editor.layers()).map(({ id }) => id)
  expect(await fonts.picture(everything)).toMatchSnapshot('international-text-first-paint.png')
})

test('Chinese letters are found for text whose own font is missing', async ({ page }) => {
  const fonts = await FontDesk.open(page)
  const { Buttons: text } = await fonts.editor.arrange([
    {
      type: 'TEXT',
      name: 'Buttons',
      text: 'Buttons 你好世界',
      textLanguage: 'zh-Hans',
      fontFamily: 'Unavailable Visual Test Face',
      fontSize: 32,
      textAutoResize: 'NONE',
      fills: [INK],
      x: 40,
      y: 40,
      width: 520,
      height: 48
    }
  ])

  // Its own font never comes: another one stands in, and the letters that one lacks are asked for.
  await expect.poll(() => fonts.readiness(text), { timeout: 10_000 }).toBe('substituted')
  expect(await fonts.fallbacks.evaluate(({ asked }) => asked)).toContain('cjk-sc')
  await fonts.editor.canvas.waitForRender()
  expect(await fonts.picture([text])).toMatchSnapshot('substituted-font-cjk-fallback.png')
})
