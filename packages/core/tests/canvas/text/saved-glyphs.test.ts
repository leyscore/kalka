import { describe, expect, test } from 'bun:test'

import { box, exported } from '#core-tests/helpers/canvas/exported'
import { BLUE, INK, RED, solid, withStage } from '#core-tests/helpers/canvas/stage'
import type { Path } from 'canvaskit-wasm'

import { createDefaultNode, type SceneNode } from '@kalka/scene-graph'

import { drawsHardEdges, followsPath } from '#core/canvas/text/saved-glyphs'

/** A square as tall as its font, whose lower left corner is at `x`, `y`. */
const square = (x: number, y: number, fontSize: number, more: object = {}) => ({
  commandsBlob: box(0, 0, 1, 1),
  x,
  y,
  fontSize,
  ...more
})

const nothing = { vertices: [], segments: [], regions: [] }
const onPath = { forward: true, tValue: 0, network: nothing, normalizedSize: { x: 100, y: 100 } }

/** Draws a text whose font cannot be found, so that its saved glyphs are drawn. */
const drawText = (
  props: Partial<SceneNode>,
  fontReadiness: () => 'exhausted' = () => 'exhausted'
) =>
  withStage((stage) => {
    stage.renderer.nodeFontReadiness = fontReadiness
    const text = stage.add('TEXT', { width: 60, height: 30, fills: [solid(INK)], ...props })
    return exported(stage, [text]).drawing
  })

describe('the glyphs saved with a text', () => {
  test('are drawn where they were, each in its own color, without waiting for a font', async () => {
    const drawing = await drawText(
      {
        text: 'fiX',
        fills: [solid(BLUE)],
        // Two letters drawn by one glyph.
        styleRuns: [{ start: 0, length: 2, style: { fills: [solid(RED, { opacity: 0.5 })] } }],
        derivedTextGlyphs: [
          square(0, 20, 20, { firstCharacter: 0 }),
          square(30, 20, 20, { firstCharacter: 2 })
        ]
      },
      () => {
        throw new Error('Saved glyphs do not need a font')
      }
    )
    expect(drawing.at(10, 10)).toEqual([255, 0, 0, 128])
    expect(drawing.at(40, 10)).toEqual([0, 0, 255, 255])
    expect([drawing.alpha(25, 10), drawing.alpha(10, 25)]).toEqual([0, 0])
  })

  test('are drawn even when the font does not exist', async () => {
    const drawing = await drawText({
      text: 'x',
      fontFamily: 'No such font',
      derivedTextGlyphs: [square(5, 25, 15)]
    })
    expect(drawing.at(12, 17)).toEqual([0, 0, 0, 255])
  })

  test('turn along a path, with the font there or not', async () => {
    const props = {
      width: 100,
      height: 100,
      text: 'x',
      fontFamily: 'Inter',
      textPathData: onPath,
      // Drawn up from its corner and turned left: the square is the one below and to the right.
      derivedTextGlyphs: [square(40, 30, 20, { rotation: -Math.PI / 2 })]
    }
    const missing = await drawText({ ...props, textPathData: null })
    const loaded = await withStage(async (stage) => {
      await stage.renderer.loadFonts()
      const text = stage.add('TEXT', { ...props, fills: [solid(INK)] })
      expect(stage.renderer.nodeFontReadiness(text)).toBe('ready')
      return exported(stage, [text]).drawing
    })
    for (const drawing of [missing, loaded]) expect(drawing.inkBox()).toEqual([40, 30, 60, 50])
  })
})

describe('the lines under saved glyphs', () => {
  const underlined = {
    text: 'ab cd',
    fontFamily: 'No such font',
    textDecoration: 'UNDERLINE' as const,
    derivedTextGlyphs: [square(2, 12, 10)]
  }
  /** Whether something is drawn under the baseline, left and right of the middle. */
  const under = (drawing: Awaited<ReturnType<typeof drawText>>) =>
    [0, 30].map((left) => {
      const rows = [15, 16].flatMap((y) =>
        Array.from({ length: 30 }, (_, x) => drawing.alpha(left + x, y))
      )
      return rows.some((alpha) => alpha > 0)
    })

  test('are drawn with the text, except where a run has none', async () => {
    expect(under(await drawText(underlined))).toEqual([true, true])
    const none = { start: 2, length: 3, style: { textDecoration: 'NONE' as const } }
    expect(under(await drawText({ ...underlined, styleRuns: [none] }))).toEqual([true, false])
    expect(under(await drawText({ ...underlined, textDecoration: 'NONE' }))).toEqual([false, false])
  })

  test('run from the first letter to the end of the last one, however stretched', async () => {
    const drawing = await drawText({
      ...underlined,
      derivedTextGlyphs: [
        square(4, 12, 10, { advance: 10 }),
        square(20, 12, 10, { advance: 10, scaleX: 2 })
      ]
    })
    const inked = (x: number) => [15, 16].some((y) => drawing.alpha(x, y) > 0)
    expect([2, 5, 17, 38, 42].map(inked)).toEqual([false, true, true, true, false])
  })

  test('have the color of the run they are under', async () => {
    const drawing = await drawText({
      ...underlined,
      textDecorationStyle: 'WAVY',
      textDecorationThickness: 2,
      textDecorationFills: [solid(RED)],
      styleRuns: [
        {
          start: 3,
          length: 2,
          style: {
            textDecorationStyle: 'DOTTED',
            textDecorationThickness: 3,
            textDecorationFills: [solid(BLUE)]
          }
        }
      ]
    })
    const red = ([r, g, b, a]: number[]) => a > 0 && r > 150 && g < 80 && b < 80
    const blue = ([r, g, b, a]: number[]) => a > 0 && b > 150 && g < 80 && r < 80
    expect(drawing.count(red)).toBeGreaterThan(0)
    expect(drawing.count(blue)).toBeGreaterThan(0)
  })
})

test('a glyph thickened once is kept for each weight, until the renderer goes', async () => {
  const seen: Path[] = []
  await withStage(({ renderer }) => {
    const glyph = square(0, 0, 10)
    for (const weight of [2, 2, 4])
      renderer.thickGlyphs.with(glyph, weight, (path) => {
        seen.push(path)
      })
    expect([seen[1] === seen[0], seen[2] === seen[0]]).toEqual([true, false])
    // Two pixels of ink are a fifth of a letter 10 pixels tall, half of it on each side.
    const sides = [...seen[0].getBounds()].map((side) => Math.round(side * 100) / 100)
    expect(sides).toEqual([-0.2, -0.2, 1.2, 1.2])
  })
  expect(seen.map((path) => path.isDeleted())).toEqual([true, true, true])
})

test.each([
  [20, 400, true],
  [20, 600, false],
  [14, 400, false]
])(
  'at %d pixels and weight %d, as Figma draws them, edges are hard: %p',
  (fontSize, fontWeight, hard) => {
    expect(drawsHardEdges(createDefaultNode(() => 'text', 'TEXT', { fontSize, fontWeight }))).toBe(
      hard
    )
  }
)

test('a text follows a path once one of its glyphs is turned', () => {
  const upright = square(0, 0, 9, { rotation: 0 })
  expect(followsPath({ derivedTextGlyphs: [upright] })).toBe(false)
  expect(followsPath({ derivedTextGlyphs: [upright, square(9, 0, 9, { rotation: 0.4 })] })).toBe(
    true
  )
})
