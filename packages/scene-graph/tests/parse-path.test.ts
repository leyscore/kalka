import { describe, expect, test } from 'bun:test'

import { parsePluginVectorPath, parseSVGPath } from '@kalka/scene-graph/parse-path'

/** A network's points, and its segments as the points they join. */
function drawn(d: string) {
  const { vertices, segments, regions } = parseSVGPath(d)
  const at = (index: number) => `${vertices[index].x},${vertices[index].y}`
  return {
    points: vertices.map((_, index) => at(index)),
    segments: segments.map(({ start, end }) => `${at(start)} ${at(end)}`),
    regions
  }
}

const SQUARE = {
  points: ['0,0', '10,0', '10,10', '0,10'],
  segments: ['0,0 10,0', '10,0 10,10', '10,10 0,10', '0,10 0,0'],
  regions: [{ windingRule: 'NONZERO' as const, loops: [[0, 1, 2, 3]] }]
}

describe('path data as a vector network', () => {
  test.each([
    ['lines', 'M0 0L10 0L10 10L0 10Z'],
    ['horizontal and vertical lines', 'M0 0H10V10H0Z'],
    ['commands relative to the pen', 'm0 0h10l0 10h-10z'],
    ['a last line back to the start', 'M0 0L10 0L10 10L0 10L0 0Z']
  ])('a square drawn with %s', (_, d) => {
    expect(drawn(d)).toEqual(SQUARE)
  })

  test('a straight segment has no tangents, and a curve has its control points’', () => {
    const [straight, curve] = parseSVGPath('M0 5L10 5C20 5 30 15 30 25').segments
    expect(straight).toMatchObject({ tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } })
    expect(curve).toMatchObject({ tangentStart: { x: 10, y: 0 }, tangentEnd: { x: 0, y: -10 } })
  })

  test('a smooth curve goes on as the last one ended', () => {
    const [, smooth, line] = parseSVGPath('M0 0C5 0 10 5 10 10S20 20 20 10L0 0').segments
    expect(smooth.tangentStart).toEqual({ x: 0, y: 5 })
    expect(smooth.tangentEnd).toEqual({ x: 0, y: 10 })
    expect(line.start).toBe(smooth.end)
  })

  test('a quadratic curve reaches two thirds of the way to its control point', () => {
    const { segments, vertices } = parseSVGPath('M0 0Q15 30 60 0L0 9')
    expect(segments[0].tangentStart).toEqual({ x: 10, y: 20 })
    expect(segments[0].tangentEnd).toEqual({ x: -30, y: 20 })
    expect(vertices[segments[1].start]).toMatchObject({ x: 60, y: 0 })
  })

  test('an arc becomes curves that stay on its circle', () => {
    const { vertices, segments } = parseSVGPath('M10 0A10 10 0 0 1 -10 0')
    expect(segments).toHaveLength(2)
    for (const { x, y } of vertices) expect(Math.hypot(x, y)).toBeCloseTo(10)
    // Leaving straight down, by the length that draws a quarter circle.
    expect(segments[0].tangentStart.x).toBeCloseTo(0)
    expect(segments[0].tangentStart.y).toBeCloseTo(5.523)
  })

  test('closed subpaths fill together, by the rule asked for', () => {
    const two = 'M0 0L10 0L10 10ZM20 20L30 20L30 30Z'
    const loops = [
      [0, 1, 2],
      [3, 4, 5]
    ]
    expect(parseSVGPath(two).regions).toEqual([{ windingRule: 'NONZERO', loops }])
    expect(parseSVGPath(two, 'EVENODD').regions).toEqual([{ windingRule: 'EVENODD', loops }])
  })

  test('an open subpath fills nothing unless asked to', () => {
    const open = 'M0 0L10 0L10 10M5 5'
    expect(drawn(open)).toEqual({
      points: ['0,0', '10,0', '10,10', '5,5'],
      segments: ['0,0 10,0', '10,0 10,10'],
      regions: []
    })
    expect(parseSVGPath(open, 'NONZERO', { includeOpenRegions: true }).regions).toEqual([
      { windingRule: 'NONZERO', loops: [[0, 1]] }
    ])
  })

  test('after closing, the pen is back where the subpath started', () => {
    expect(drawn('M1 2L9 2L9 8zl0 -2').segments.at(-1)).toBe('1,2 1,0')
  })

  test('a path that breaks off draws nothing', () => {
    expect(parseSVGPath('M0 0L10 0L')).toEqual({ vertices: [], segments: [], regions: [] })
  })

  test('a ring keeps an open outer square out of its fill unless asked to', () => {
    // An open outer square around a closed inner square, as filled icon sets often draw a ring.
    const ring = 'M0 0h24v24H0M6 6v12h12V6z'
    const inner = [3, 4, 5, 6]
    expect(parseSVGPath(ring).regions.map(({ loops }) => loops)).toEqual([[inner]])
    const filled = parseSVGPath(ring, 'EVENODD', { includeOpenRegions: true })
    expect(filled.regions).toEqual([{ windingRule: 'EVENODD', loops: [[0, 1, 2], inner] }])
  })
})

describe('path data from a plugin', () => {
  test('fills its open subpaths by the rule given, or by none', () => {
    const open = 'M 0 0 L 10 0 L 10 10'
    const filled = parsePluginVectorPath(open, 'EVENODD')
    expect(filled).toMatchObject({
      ok: true,
      network: { regions: [{ windingRule: 'EVENODD', loops: [[0, 1]] }] }
    })
    const outline = parsePluginVectorPath(`${open} Z`, 'NONE')
    expect(outline).toMatchObject({ ok: true, network: { regions: [] } })
  })

  test('is refused with the first command that Figma does not take', () => {
    expect(parsePluginVectorPath('M 0 0 H 10 l 5 5', 'NONZERO')).toEqual({
      ok: false,
      error: 'Unsupported path command H'
    })
    expect(parsePluginVectorPath('M 0', 'NONZERO')).toMatchObject({ ok: false })
  })
})
