import { beforeAll, describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { loadFixtureFont, loadInter, textLayer } from '#core-tests/helpers/text'
import { uniq } from 'es-toolkit/array'

import type { SceneNode } from '@kalka/scene-graph'

import { fontManager } from '#core/text/fonts'
import {
  fontGlyphCoverageSync,
  getGlyphOutlineMetricsSync,
  glyphOutlineSourceSync,
  hasGlyphOutlines,
  measureTextWithOpenType
} from '#core/text/opentype'
import { getTextOutlineSupport, textNodeToOutlineLayout } from '#core/text/outlines'

const FAMILY = 'Outline Sans'
const HAN = 'Outline Han'

beforeAll(async () => {
  await loadInter(FAMILY)
  await loadInter(FAMILY, 'Bold')
  await loadFixtureFont(HAN, 'NotoSansSC-Regular.ttf')
  await loadFixtureFont('Outline Variable', 'InterVariable-Latin.ttf')
  fontManager.markLoaded('Outline Broken', 'Regular', new ArrayBuffer(64))
})

const face = (family: string, style = 'Regular') => ({ family, style })

describe('the outlines of a font', () => {
  test('are known once a file that can be read is loaded', () => {
    expect(hasGlyphOutlines(face(FAMILY))).toBe(true)
    expect(hasGlyphOutlines(face(FAMILY, 'Italic'))).toBe(false)
    expect(hasGlyphOutlines(face('Outline Broken'))).toBe(false)
    expect(getGlyphOutlineMetricsSync('A', { ...face('Outline Broken'), size: 16 })).toBeNull()
  })

  test('come with the place of each glyph', () => {
    const [a, v] = expectDefined(getGlyphOutlineMetricsSync('AV', { ...face(FAMILY), size: 100 }))
    const [half] = expectDefined(getGlyphOutlineMetricsSync('A', { ...face(FAMILY), size: 50 }))
    expect(a.commands.length).toBeGreaterThan(3)
    expect(a.x).toBe(0)
    expect(v.x).toBe(a.advance)
    expect(a.advance).toBeCloseTo(half.advance * 2)
  })

  test('tell which characters the font draws', () => {
    expect(fontGlyphCoverageSync(face(FAMILY), 'é')).toBe('has')
    expect(fontGlyphCoverageSync(face(FAMILY), '你')).toBe('missing')
    expect(fontGlyphCoverageSync(face('Outline Broken'), 'a')).toBe('unknown')
    expect(fontGlyphCoverageSync(face('Not Loaded'), 'a')).toBe('unknown')
  })

  test('are read by glyph ID, except from a variable font', () => {
    const font = expectDefined(glyphOutlineSourceSync(face(FAMILY)))
    expect(font.covers('Hello')).toBe(true)
    expect(font.covers('Hello 你')).toBe(false)
    expect(font.outline(5, 16)?.length).toBeGreaterThan(0)
    expect(font.outline(65_535, 16)).toBeNull()
    expect(glyphOutlineSourceSync(face('Outline Variable'))).toBeNull()
  })

  test('measure text without a renderer', () => {
    const measure = (maxWidth?: number, lineHeight?: number) =>
      measureTextWithOpenType(
        'Hello world',
        { ...face(FAMILY), size: 20 },
        { maxWidth, lineHeight }
      )
    const line = expectDefined(measure())
    expect(line.width).toBeGreaterThan(80)
    expect(line.height).toBeGreaterThanOrEqual(20)
    expect(measure(line.width + 1)).toEqual(line)
    expect(measure(line.width / 2 - 1, 30)).toEqual({ width: line.width / 2 - 1, height: 90 })
    expect(measureTextWithOpenType('Hello', { ...face('Not Loaded'), size: 20 })).toBeNull()
  })
})

const layer = (text: string, props: Partial<SceneNode> = {}) =>
  textLayer(text, {
    fontFamily: FAMILY,
    fontWeight: 400,
    fontSize: 20,
    lineHeight: 30,
    textAutoResize: 'WIDTH_AND_HEIGHT',
    ...props
  })

function layoutOf(text: string, props: Partial<SceneNode> = {}) {
  return expectDefined(textNodeToOutlineLayout(layer(text, props)), 'outline layout')
}

/** The baselines letters stand on, the first one first. */
const baselines = (layout: ReturnType<typeof layoutOf>) => uniq(layout.glyphs.map(({ y }) => y))

describe('text as outlines', () => {
  test('says why a text cannot become outlines', () => {
    const reason = (node: SceneNode) => {
      const support = getTextOutlineSupport(node)
      return support.supported ? null : support.reason
    }
    expect(reason(layer('Hello\nworld'))).toBeNull()
    expect(reason({ ...layer('Hello'), type: 'FRAME' })).toBe('not-text')
    expect(reason(layer(''))).toBe('empty-text')
    expect(reason(layer('مرحبا'))).toBe('complex-script')
    expect(reason(layer('Hello', { fontFamily: 'Not Loaded' }))).toBe('missing-font')
    expect(reason(layer('Hello 😀'))).toBe('missing-glyph')
    expect(textNodeToOutlineLayout(layer('Hello 😀'))).toBeNull()
  })

  test('sets each line under the last, as wide as the widest', () => {
    const layout = layoutOf('Hi\nHello')
    expect(layout.glyphs).toHaveLength(7)
    expect(baselines(layout)).toEqual([30, 60])
    expect(layout.height).toBe(60)
    expect(layout.width).toBeCloseTo(layoutOf('Hello').width)
  })

  test('spaces letters out', () => {
    expect(layoutOf('Hello', { letterSpacing: 3 }).width).toBeCloseTo(layoutOf('Hello').width + 15)
  })

  test('places the lines in the box as they are aligned', () => {
    const { width, glyphs } = layoutOf('Hi')
    const placed = (props: Partial<SceneNode>) =>
      layoutOf('Hi', { width: 200, height: 130, ...props }).glyphs[0]
    expect(placed({})).toMatchObject({ x: glyphs[0].x, y: 30 })
    const centered = placed({ textAlignHorizontal: 'CENTER', textAlignVertical: 'CENTER' })
    expect(centered.x).toBeCloseTo((200 - width) / 2)
    expect(centered.y).toBe(80)
    const last = placed({ textAlignHorizontal: 'RIGHT', textAlignVertical: 'BOTTOM' })
    expect(last.x).toBeCloseTo(200 - width)
    expect(last.y).toBe(130)
    // Text larger than its box starts at its corner.
    expect(
      placed({ width: 5, height: 5, textAlignHorizontal: 'RIGHT', textAlignVertical: 'BOTTOM' })
    ).toMatchObject({ x: 0, y: 30 })
  })

  test('draws each run in its own style', () => {
    const big = { start: 1, length: 1, style: { fontSize: 40 } }
    const layout = layoutOf('aaa', { styleRuns: [big] })
    const [first, second, third] = layout.glyphs.map(({ x }) => x)
    expect(third - second).toBeCloseTo(2 * (second - first))
    // A run that changes no letter does not split the text it is in.
    const plain = { start: 1, length: 1, style: { textDecoration: 'UNDERLINE' as const } }
    expect(layoutOf('AVA', { styleRuns: [plain] })).toEqual(layoutOf('AVA'))
  })

  test('wraps text of mixed styles after a space, or inside a word too long for a line', () => {
    const styleRuns = [{ start: 0, length: 1, style: { fontWeight: 700 } }]
    const wrapped = (text: string, width: number) =>
      baselines(layoutOf(text, { styleRuns, width, textAutoResize: 'HEIGHT' })).length
    const word = layoutOf('Hello').width
    expect(wrapped('Hello Hello', word * 3)).toBe(1)
    expect(wrapped('Hello Hello', word * 1.5)).toBe(2)
    expect(wrapped('Hellohello', word * 0.6)).toBeGreaterThan(2)
    expect(wrapped('Hello Hello', 0)).toBe(1)
  })

  test('draws a character its font lacks with a fallback that has it', () => {
    const fallbacks = fontManager.getCJKFallbackFamilies()
    // Other tests may have loaded some.
    const others = fallbacks.splice(0)
    try {
      expect(textNodeToOutlineLayout(layer('a你'))).toBeNull()
      fallbacks.push(HAN)
      const [, han] = layoutOf('a你').glyphs
      const [own] = expectDefined(getGlyphOutlineMetricsSync('你', { ...face(HAN), size: 20 }))
      expect(han.commands).toEqual(own.commands)
    } finally {
      fallbacks.splice(0, fallbacks.length, ...others)
    }
  })
})
