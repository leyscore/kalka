import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { INK, solid, withStage, type Stage } from '#core-tests/helpers/canvas/stage'
import { loadFixtureFont, loadInter, textLayer } from '#core-tests/helpers/text'

import type { SceneNode } from '@kalka/scene-graph'

import type { SkiaRenderer } from '#core/canvas/renderer'
import { buildParagraph, isNodeFontLoaded, nodeFontReadiness } from '#core/canvas/text'
import { fontManager } from '#core/text/fonts'
import { fontFaceDemand, fontResolver, missingGlyphOccurrences } from '#core/text/resolver'

const LATIN = 'Latin Letters'
const CHINESE = 'Chinese Letters'
const ARABIC = 'Arabic Letters'

/** A stage whose renderer has only the fonts that a test loaded. */
const withFonts = <Result>(
  use: (stage: Stage, renderer: SkiaRenderer) => Result | Promise<Result>
): Promise<Result> =>
  withStage(
    async (stage) => {
      await stage.renderer.loadFonts()
      return use(stage, stage.renderer)
    },
    { width: 220, height: 60 }
  )

/** How wide a text is on one line. */
function lineWidth(renderer: SkiaRenderer, text: SceneNode): number {
  const paragraph = buildParagraph(renderer, text)
  try {
    paragraph.layout(2000)
    return paragraph.getLongestLine()
  } finally {
    paragraph.delete()
  }
}

// The families that stand in for others are kept by the whole process: each test starts without
// any, and leaves those it found.
const families = [fontManager.getCJKFallbackFamilies(), fontManager.getArabicFallbackFamilies()]
let found: string[][]

beforeEach(async () => {
  found = families.map((list) => list.splice(0))
  await loadInter(LATIN)
})
afterEach(() => {
  for (const [index, list] of families.entries()) list.splice(0, list.length, ...found[index])
})

describe('letters that the font of a text does not have', () => {
  test('are found in what was shaped, those written with two units too', async () => {
    const text = 'x𠀀y'
    await withFonts((_, renderer) => {
      const paragraph = buildParagraph(renderer, textLayer(text, { fontFamily: LATIN }))
      paragraph.layout(200)
      const missing = missingGlyphOccurrences(text, paragraph.getShapedLines())
      paragraph.delete()
      expect(missing).toEqual([{ character: '𠀀', utf16Start: 1 }])
    })
  })

  test('are asked for, even when the font itself is another in its place', async () => {
    const load = spyOn(fontManager, 'ensureFallbackPack').mockResolvedValue({})
    const face = fontFaceDemand({ family: 'Nowhere Sans', style: 'Regular' })
    fontResolver.exhaust(face)
    try {
      await withFonts(async (_, renderer) => {
        const text = textLayer('设计', { fontFamily: 'Nowhere Sans' })
        expect(nodeFontReadiness(renderer, text)).toBe('pending')
        await Promise.resolve()
      })
      const [[scripts]] = load.mock.calls
      expect(scripts?.filter((script) => script.startsWith('cjk'))).not.toBeEmpty()
    } finally {
      load.mockRestore()
      fontResolver.reset(face)
    }
  })

  test.each([
    {
      text: '永和九年',
      family: CHINESE,
      file: 'NotoSansSC-Regular.ttf',
      use: () => fontManager.setCJKFallbackFamily(CHINESE)
    },
    {
      text: 'السلام عليكم',
      family: ARABIC,
      file: 'NotoNaskhArabic-Regular.ttf',
      use: () => fontManager.setArabicFallbackFamily(ARABIC)
    }
  ])('are drawn with a font that has them: $text', async ({ text, family, file, use }) => {
    // A font may be loaded several times over, as each text that needs it asks for it.
    for (let time = 0; time < 3; time++) await loadFixtureFont(family, file)

    const draw = () =>
      withFonts((stage) => {
        // Drawn whatever the fonts, so as to see what is there in place of the letters.
        stage.renderer.nodeFontReadiness = () => 'ready'
        const words = { text, fontFamily: LATIN, fontSize: 32, width: 220, height: 60 }
        stage.add('TEXT', { ...words, fills: [solid(INK)] })
        return stage.draw()
      })
    const boxes = await draw()
    use()
    const letters = await draw()

    expect(letters.count(([, , , alpha]) => alpha > 128)).toBeGreaterThan(450)
    expect(letters).not.toEqual(boxes)
  })
})

test('a font that has all the letters of a text needs no other', async () => {
  await loadFixtureFont(CHINESE, 'NotoSansSC-Regular.ttf')
  await withFonts((_, renderer) => {
    const text = textLayer('永和九年', { fontFamily: CHINESE, fontWeight: 400 })
    expect(isNodeFontLoaded(renderer, text)).toBeTrue()
  })
})

describe('a text', () => {
  test('is set in the bold one where it is bold', async () => {
    const bold = await fontManager.fetchBundledFont('/Inter-Bold.ttf')
    if (!bold) throw new Error('Inter has no bold face')
    fontManager.markLoaded(LATIN, 'Bold', bold)
    await withFonts((_, renderer) => {
      const words = (fontWeight: number) =>
        textLayer('Wide open spaces', { fontFamily: LATIN, fontSize: 64, fontWeight })
      expect(lineWidth(renderer, words(700))).toBeGreaterThan(lineWidth(renderer, words(400)))
    })
  })

  test('is set in the upright one where there is no italic', async () => {
    const text = textLayer('Leaning over', { fontFamily: LATIN, italic: true })
    const italic = fontFaceDemand({ family: LATIN, style: 'Regular Italic' }, text.text)
    fontResolver.reset(italic)
    fontResolver.exhaust(italic)
    try {
      await withFonts((_, renderer) => {
        expect(isNodeFontLoaded(renderer, text)).toBeTrue()
        expect(lineWidth(renderer, text)).toBeGreaterThan(0)
      })
    } finally {
      fontResolver.reset(italic)
    }
  })
})
