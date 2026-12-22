import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { parseFixture } from '#core-tests/helpers/fig/fixtures'

import type { DerivedTextGlyph, TextPathData, Vector } from '@kalka/scene-graph'

import {
  calibratePathTextLayout,
  fitTextPathBoxToGlyphs,
  layoutPathTextFromAdvances,
  nearestArcPoint,
  pathTextSelectionBand,
  pointAtArc,
  reflowPathTextGlyphs,
  sampleTextPath
} from '#core/text/path'

const RADIUS = 100
const CENTER = 128
const BOX = { x: 0, y: 0, width: 256, height: 256 }
/** How far a cubic's handles reach for a quarter of a circle of radius 1. */
const QUARTER = 0.5523 * RADIUS

/** A circle drawn clockwise on screen from its rightmost point. */
function circle(forward = true): TextPathData {
  const corners = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1]
  ]
  return {
    network: {
      vertices: corners.map(([x, y]) => ({ x: CENTER + x * RADIUS, y: CENTER + y * RADIUS })),
      segments: corners.map(([x, y], start) => ({
        start,
        end: (start + 1) % 4,
        tangentStart: { x: -y * QUARTER, y: x * QUARTER },
        tangentEnd: { x: x * QUARTER, y: y * QUARTER }
      })),
      regions: []
    },
    normalizedSize: { x: BOX.width, y: BOX.height },
    tValue: 0,
    forward
  }
}

/** A straight line of 200 across the middle of a box 40 high. */
const LINE: TextPathData = {
  network: {
    vertices: [
      { x: 0, y: 20 },
      { x: 200, y: 20 }
    ],
    segments: [{ start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }],
    regions: []
  },
  normalizedSize: { x: 200, y: 40 },
  tValue: 0,
  forward: true
}
const LINE_BOX = { x: 0, y: 0, width: 200, height: 40 }

const letters = (count: number, fontSize = 40) =>
  Array.from({ length: count }, (_, index) => ({
    commandsBlob: Uint8Array.of(index),
    fontSize,
    advance: 0.6
  }))

const fromCenter = ({ x, y }: Vector) => Math.hypot(x - CENTER, y - CENTER)

function expectSamePlaces(actual: DerivedTextGlyph[] | null, expected: DerivedTextGlyph[]) {
  expect(actual).toHaveLength(expected.length)
  for (const [index, glyph] of (actual ?? []).entries()) {
    expect(glyph.x).toBeCloseTo(expected[index].x, 1)
    expect(glyph.y).toBeCloseTo(expected[index].y, 1)
    const turned = (glyph.rotation ?? 0) - (expected[index].rotation ?? 0)
    expect(Math.cos(turned)).toBeCloseTo(1, 3)
  }
}

describe('a curve text runs along', () => {
  test('is as long as it is in its box, and stretches with it', () => {
    const path = expectDefined(sampleTextPath(circle(), BOX))
    expect(path.length).toBeCloseTo(2 * Math.PI * RADIUS, 0)
    expect(path.closed).toBe(true)
    const line = expectDefined(sampleTextPath(LINE, { x: 10, y: 0, width: 400, height: 40 }))
    expect(line.length).toBeCloseTo(400)
    expect(line.closed).toBe(false)
    const point = pointAtArc(line, 100)
    expect(point).toMatchObject({ y: 20, tx: 1, ty: 0, s: 100 })
    expect(point.x).toBeCloseTo(110, 0)
  })

  test('does not exist without a size, a segment or a length', () => {
    const { network } = LINE
    expect(sampleTextPath({ ...LINE, normalizedSize: { x: 0, y: 40 } }, LINE_BOX)).toBeNull()
    expect(sampleTextPath({ ...LINE, network: { ...network, segments: [] } }, LINE_BOX)).toBeNull()
    expect(sampleTextPath(LINE, { ...LINE_BOX, width: 0 })).toBeNull()
    const astray = { ...network, segments: [{ ...network.segments[0], end: 9 }] }
    expect(sampleTextPath({ ...LINE, network: astray }, LINE_BOX)).toBeNull()
  })

  test('goes round when it is closed, and stops at its ends when it is open', () => {
    const path = expectDefined(sampleTextPath(circle(), BOX))
    for (const fraction of [0, 0.1, 0.25, 0.8])
      expect(fromCenter(pointAtArc(path, fraction * path.length))).toBeCloseTo(RADIUS, 0)
    const past = pointAtArc(path, path.length * 1.25)
    expect(past.s).toBeCloseTo(path.length * 0.25)
    expect(pointAtArc(path, -path.length * 0.75).x).toBeCloseTo(past.x)

    const line = expectDefined(sampleTextPath(LINE, LINE_BOX))
    expect(pointAtArc(line, 900).x).toBeCloseTo(200)
    expect(pointAtArc(line, -5).x).toBeCloseTo(0)
  })

  test('has a point nearest to any other', () => {
    const line = expectDefined(sampleTextPath(LINE, LINE_BOX))
    expect(nearestArcPoint(line, 61.3, -40).x).toBeCloseTo(61.3, 0)
    expect(nearestArcPoint(line, -30, 0).s).toBeCloseTo(0)
  })
})

describe('glyphs along a curve', () => {
  test('stand one after another, off the curve and turned with it', () => {
    const glyphs = layoutPathTextFromAdvances(
      LINE,
      LINE_BOX,
      { anchor: 0.1, offset: -5 },
      letters(3, 20)
    )
    expect(glyphs?.map(({ x }) => Math.round(x))).toEqual([20, 32, 44])
    expect(glyphs?.[0].y).toBeCloseTo(15)
    expect(glyphs?.[0].rotation).toBeCloseTo(0)
    const around = expectDefined(
      layoutPathTextFromAdvances(circle(), BOX, { anchor: 0, offset: 10 }, letters(8))
    )
    for (const glyph of around) expect(fromCenter(glyph)).toBeCloseTo(RADIUS - 10, 0)
  })

  test('run the other way on a curve that text reads backwards', () => {
    const glyphs = layoutPathTextFromAdvances(
      { ...LINE, forward: false },
      LINE_BOX,
      { anchor: 0.5, offset: 0 },
      letters(2, 20)
    )
    expect(glyphs?.map(({ x }) => Math.round(x))).toEqual([100, 88])
    expect(Math.abs(glyphs?.[0].rotation ?? 0)).toBeCloseTo(Math.PI)
  })

  test('keep their places, even across the start of a closed curve', () => {
    for (const forward of [true, false]) {
      const data = circle(forward)
      const glyphs = expectDefined(
        layoutPathTextFromAdvances(
          data,
          BOX,
          { anchor: forward ? 0.95 : 0.05, offset: 4 },
          letters(5)
        )
      )
      const layout = expectDefined(calibratePathTextLayout(glyphs, data, BOX))
      expect(layout.deltas.every((delta) => delta * (forward ? 1 : -1) >= 0)).toBe(true)
      for (const offset of layout.offsets) expect(offset).toBeCloseTo(4, 1)
      expectSamePlaces(reflowPathTextGlyphs(glyphs, data, layout, BOX), glyphs)
    }
  })

  test('keep their size and distances on a stretched curve', () => {
    const data = circle()
    const glyphs = expectDefined(
      layoutPathTextFromAdvances(data, BOX, { anchor: 0.1, offset: 0 }, letters(3))
    ).map((glyph) => ({ ...glyph, scaleX: 2, scaleY: 2 }))
    const layout = expectDefined(calibratePathTextLayout(glyphs, data, BOX))
    const wide = { ...BOX, width: 512 }
    const moved = expectDefined(reflowPathTextGlyphs(glyphs, data, layout, wide))
    const path = expectDefined(sampleTextPath(data, wide))
    for (const [index, glyph] of moved.entries()) {
      const under = nearestArcPoint(path, glyph.x, glyph.y)
      expect(Math.hypot(under.x - glyph.x, under.y - glyph.y)).toBeLessThan(0.5)
      expect(under.s).toBeCloseTo(layout.anchor * path.length + layout.deltas[index], 0)
      expect(glyph).toMatchObject({ fontSize: 40, scaleX: undefined, scaleY: undefined })
      expect(glyph.commandsBlob).toEqual(glyphs[index].commandsBlob)
      expect(glyph.commandsBlob).not.toBe(glyphs[index].commandsBlob)
    }
    expect(reflowPathTextGlyphs(glyphs.slice(1), data, layout, wide)).toBeNull()
    expect(calibratePathTextLayout([], data, BOX)).toBeNull()
  })
})

describe('what the selection draws of text on a curve', () => {
  const glyphsAt = (...degrees: number[]) =>
    degrees.map((degree) => {
      const angle = (degree * Math.PI) / 180
      return {
        x: CENTER + RADIUS * Math.cos(angle),
        y: CENTER + RADIUS * Math.sin(angle),
        fontSize: 40,
        rotation: 0
      }
    })
  const points = (band: number[]) =>
    Array.from({ length: band.length / 2 }, (_, index) => ({
      x: band[index * 2],
      y: band[index * 2 + 1]
    }))

  test('is a band over the letters only, also across the start of the curve', () => {
    const glyphs = glyphsAt(-30, -20, -10, 10, 20, 30)
    const band = points(expectDefined(pathTextSelectionBand(circle(), BOX, glyphs)))
    for (const point of band) {
      const distances = glyphs.map(({ x, y }) => Math.hypot(point.x - x, point.y - y))
      expect(Math.min(...distances)).toBeLessThan(60)
    }
  })

  test('is a band as high as the letters, on the side they stand', () => {
    const glyphs = layoutPathTextFromAdvances(
      LINE,
      LINE_BOX,
      { anchor: 0.25, offset: 0 },
      letters(3, 20)
    )
    const band = points(expectDefined(pathTextSelectionBand(LINE, LINE_BOX, glyphs)))
    const ys = band.map(({ y }) => y)
    expect(Math.min(...ys)).toBeCloseTo(20 - 20 * 0.72)
    expect(Math.max(...ys)).toBeCloseTo(20 + 20 * 0.14)
    expect(pathTextSelectionBand(LINE, LINE_BOX, [])).toBeNull()
  })

  test('is the curve in the box that lays it on the letters', () => {
    const drawn = { x: 6, y: -3, width: 256 * 1.04, height: 200 * 1.04 }
    const given = { x: 0, y: 0, width: 256, height: 200 }
    const glyphs = expectDefined(
      layoutPathTextFromAdvances(circle(), drawn, { anchor: 0, offset: 0 }, letters(20))
    )
    const fitted = expectDefined(fitTextPathBoxToGlyphs(circle(), given, glyphs))
    expect(fitted.width / fitted.height).toBeCloseTo(given.width / given.height)
    expect(fitted.width).toBeCloseTo(drawn.width, 0)
    expect(fitted.x).toBeCloseTo(drawn.x, 0)
    expect(fitted.y).toBeCloseTo(drawn.y, 0)
    expect(fitTextPathBoxToGlyphs(circle(), given, glyphs)).toBe(fitted)
    expect(fitTextPathBoxToGlyphs(circle(), given, null)).toBeNull()
    expect(fitTextPathBoxToGlyphs(circle(), { ...given, width: 0 }, [...glyphs])).toBeNull()
  })
})

test('a file from Figma keeps its glyphs on their curve', async () => {
  const graph = await parseFixture('circle-text.fig')
  const text = expectDefined([...graph.getAllNodes()].find((node) => node.textPathData))
  const data = expectDefined(text.textPathData)
  const box = expectDefined(text.textPathBox)
  const glyphs = expectDefined(text.derivedTextGlyphs)
  const layout = expectDefined(calibratePathTextLayout(glyphs, data, box))
  expectSamePlaces(reflowPathTextGlyphs(glyphs, data, layout, box), glyphs)

  const furthest = (within: typeof box) => {
    const path = expectDefined(sampleTextPath(data, within))
    return Math.max(
      ...glyphs.map(({ x, y }) => {
        const point = nearestArcPoint(path, x, y)
        return Math.hypot(point.x - x, point.y - y)
      })
    )
  }
  expect(furthest(box)).toBeGreaterThan(15)
  expect(furthest(expectDefined(fitTextPathBoxToGlyphs(data, box, glyphs)))).toBeLessThan(12)
})
