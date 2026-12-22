import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import { svgToVectorPaths } from '@kalka/core/vector'
import { computeBounds } from '@kalka/scene-graph/geometry'
import { gradientPoint } from '@kalka/scene-graph/gradient'
import type { Rect, Size, Vector } from '@kalka/scene-graph/primitives'

const SQUARE = { width: 100, height: 100 }

type Options = Parameters<typeof svgToVectorPaths>[2]

function drawn(root: string, body: string, bounds: Size = SQUARE, options?: Options) {
  return expectDefined(svgToVectorPaths(`<svg ${root}>${body}</svg>`, bounds, options), 'drawing')
}

function expectBox(actual: Rect, x: number, y: number, width: number, height: number) {
  expect(actual.x).toBeCloseTo(x, 6)
  expect(actual.y).toBeCloseTo(y, 6)
  expect(actual.width).toBeCloseTo(width, 6)
  expect(actual.height).toBeCloseTo(height, 6)
}

function expectClose(actual: Vector, x: number, y: number) {
  expect(actual.x).toBeCloseTo(x, 6)
  expect(actual.y).toBeCloseTo(y, 6)
}

const box = (x: number, y: number, size: number, rest = '') =>
  `<path d="M${x} ${y}h${size}v${size}h${-size}z" ${rest}/>`

describe('where an SVG is drawn', () => {
  test('its viewBox fills the bounds, whatever its width and height', () => {
    const root = 'viewBox="50 50 1000 500" width="20" height="30"'
    const { contentBounds } = drawn(root, box(50, 50, 500), { width: 200, height: 100 })
    expectBox(contentBounds, 0, 0, 100, 100)
  })

  test('without a viewBox, its width and height do', () => {
    const { contentBounds } = drawn(`width='50' height='25'`, box(5, 5, 20))
    expectBox(contentBounds, 10, 20, 40, 80)
  })

  test.each([
    ['', 50, 0, 100],
    ['xMinYMid', 0, 0, 100],
    ['xMaxYMid meet', 100, 0, 100],
    ['xMidYMax slice', 0, -100, 200],
    ['xMidYMin slice', 0, 0, 200]
  ])('keeps its proportions when asked, aligned by "%s"', (value, x, y, size) => {
    const root = `viewBox="0 0 10 10" ${value && `preserveAspectRatio="${value}"`}`
    const wide = { width: 200, height: 100 }
    const { contentBounds } = drawn(root, box(0, 0, 10), wide, { preserveAspectRatio: true })
    expectBox(contentBounds, x, y, size, size)
  })

  test('is stretched when it asks not to keep its proportions', () => {
    const root = 'viewBox="0 0 10 10" preserveAspectRatio="none"'
    const wide = { width: 200, height: 100 }
    const { contentBounds } = drawn(root, box(0, 0, 10), wide, { preserveAspectRatio: true })
    expectBox(contentBounds, 0, 0, 200, 100)
  })

  test('draws nothing when it holds nothing', () => {
    expect(svgToVectorPaths('<svg viewBox="0 0 9 9"/>', SQUARE)).toBeNull()
  })
})

describe('paths of an SVG', () => {
  test('keep their own transform, before the viewBox scales them', () => {
    const root = 'viewBox="0 0 50 50"'
    const { paths } = drawn(
      root,
      box(0, 0, 10, 'transform="translate(5 10)"') + box(5, 5, 10, 'transform="scale(2)"')
    )
    const [moved, scaled] = paths.map(({ vectorNetwork: { vertices } }) =>
      computeBounds(vertices.map(({ x, y }) => ({ x, y, width: 0, height: 0 })))
    )
    expectBox(moved, 10, 20, 20, 20)
    expectBox(scaled, 20, 20, 40, 40)
  })

  test('have their curves scaled on each axis', () => {
    const curve = '<path d="M0 100C40 0 60 200 100 100"/>'
    const bounds = { width: 300, height: 100 }
    const { segments } = drawn('viewBox="0 0 100 200"', curve, bounds).paths[0].vectorNetwork
    expectClose(segments[0].tangentStart, 120, -50)
    expectClose(segments[0].tangentEnd, -120, 50)
  })

  test('are painted with their colors, or the default one', () => {
    const { paths } = drawn(
      'viewBox="0 0 100 100"',
      box(0, 0, 9, 'fill="#f00" fill-opacity="0.5"') +
        box(0, 0, 9) +
        box(0, 0, 9, 'fill="none" stroke="currentColor" stroke-width="2"'),
      { width: 200, height: 300 },
      { defaultColor: '#0f0' }
    )
    const [red, green] = ['#f00', '#0f0'].map((color) => ({
      r: Number(color === '#f00'),
      g: Number(color === '#0f0'),
      b: 0,
      a: 1
    }))
    const [colored, bare, outlined] = paths
    expect(colored.fills).toEqual([{ type: 'SOLID', color: red, opacity: 0.5, visible: true }])
    expect(bare).toMatchObject({ fills: [{ color: green, opacity: 1 }], strokes: [] })
    // A stroke cannot stretch, so it grows by the smaller scale.
    expect(outlined).toMatchObject({ fills: [], strokes: [{ color: green, weight: 4 }] })
  })
})

describe('clips of an SVG', () => {
  test('are drawn once for all they clip, unless they follow the box of each', () => {
    const { paths, texts } = drawn(
      'viewBox="0 0 50 50"',
      `<clipPath id="fixed"><rect width="10" height="10"/></clipPath>
      <clipPath id="own" clipPathUnits="objectBoundingBox"><rect width=".5" height="1"/></clipPath>
      <g clip-path="url(#fixed)">${box(0, 0, 9) + box(1, 1, 9)}</g>
      <g clip-path="url(#own)">${box(0, 0, 10) + box(20, 20, 20)}<text>Hi</text></g>`
    )
    const clipBoxes = paths.map(({ clips }) => {
      const [shape] = expectDefined(clips, 'clips')[0].shapes
      return computeBounds(shape.vertices.map(({ x, y }) => ({ x, y, width: 0, height: 0 })))
    })
    expect(paths[0].clips).toBe(expectDefined(paths[1].clips))
    expectBox(clipBoxes[0], 0, 0, 20, 20)
    expectBox(clipBoxes[2], 0, 0, 10, 20)
    expectBox(clipBoxes[3], 40, 40, 20, 40)
    expect(texts[0].clips).toEqual([{ id: 'own', shapes: [] }])
  })
})

test('text keeps its own coordinates, with the matrix that places it', () => {
  const text = '<text x="3" y="4" fill="#f00" transform="translate(5 6) scale(2)">Hi</text>'
  const [{ matrix, pieces }] = drawn('viewBox="0 0 50 100"', text).texts
  const expected = [4, 0, 10, 0, 2, 6, 0, 0, 1]
  for (const [index, value] of matrix.entries()) expect(value).toBeCloseTo(expected[index], 6)
  expect(pieces).toMatchObject([{ x: 3, y: 4, runs: [{ text: 'Hi', fills: [{ type: 'SOLID' }] }] }])
})

describe('gradients of an SVG', () => {
  const STOPS = '<stop offset="0" stop-color="#000"/><stop offset="100%" stop-color="#fff"/>'

  /** The fill of a path in the middle half of the bounds. */
  function fillFrom(gradient: string, rest = '') {
    const body = `<defs>${gradient}</defs>${box(25, 25, 50, `fill="url(#g)" ${rest}`)}`
    return drawn('viewBox="0 0 100 100" xmlns:xlink="http://www.w3.org/1999/xlink"', body).paths[0]
      .fills[0]
  }

  /** Where points of a gradient's own square land in the box of the path. */
  function placed(gradient: string, points: Vector[], rest?: string) {
    const transform = expectDefined(fillFrom(gradient, rest).gradientTransform, 'transform')
    return points.map((point) => gradientPoint(transform, point))
  }

  const LINE_ENDS = [
    { x: 0, y: 0.5 },
    { x: 1, y: 0.5 }
  ]
  const CIRCLE_POINTS = [
    { x: 0.5, y: 0.5 },
    { x: 1, y: 0.5 },
    { x: 0.5, y: 1 }
  ]

  test('run across the path by default, with their stops in order', () => {
    const stops =
      '<stop offset="2" stop-color="#fff" stop-opacity="0.5"/><stop offset="10%" stop-color="#000"/>'
    const fill = fillFrom(`<linearGradient id="g">${stops}</linearGradient>`, 'fill-opacity="0.3"')
    expect(fill).toMatchObject({ type: 'GRADIENT_LINEAR', opacity: 0.3, visible: true })
    expect(fill.gradientStops).toEqual([
      { position: 0.1, color: { r: 0, g: 0, b: 0, a: 1 } },
      { position: 1, color: { r: 1, g: 1, b: 1, a: 0.5 } }
    ])
    const [start, end] = placed(`<linearGradient id="g">${STOPS}</linearGradient>`, LINE_ENDS)
    expectClose(start, 0, 0)
    expectClose(end, 1, 0)
  })

  test('in SVG coordinates follow the path’s transform and their own', () => {
    const line = 'gradientUnits="userSpaceOnUse" x1="25" y1="25" x2="75" y2="25"'
    const plain = `<linearGradient id="g" ${line}>${STOPS}</linearGradient>`
    const [start, end] = placed(plain, LINE_ENDS, 'transform="translate(10 10) scale(0.5)"')
    expectClose(start, 0, 0)
    expectClose(end, 1, 0)
    const turned = plain.replace('id=', 'gradientTransform="rotate(90 50 50)" id=')
    const [top, bottom] = placed(turned, LINE_ENDS)
    expectClose(top, 1, 0)
    expectClose(bottom, 1, 1)
  })

  test('from a center keep both of their radii', () => {
    const circle = 'gradientUnits="userSpaceOnUse" cx="50" cy="50" r="25"'
    const radial = `<radialGradient id="g" ${circle}>${STOPS}</radialGradient>`
    expect(fillFrom(radial).type).toBe('GRADIENT_RADIAL')
    const [center, right, bottom] = placed(radial, CIRCLE_POINTS)
    expectClose(center, 0.5, 0.5)
    expectClose(right, 1, 0.5)
    expectClose(bottom, 0.5, 1)
    const turned = radial.replace('id=', 'gradientTransform="rotate(90 50 50)" id=')
    const [, down, left] = placed(turned, CIRCLE_POINTS)
    expectClose(down, 0.5, 1)
    expectClose(left, 0, 0.5)
  })

  test('take what they leave out from the gradient they refer to', () => {
    const base = `<linearGradient id="base" x1="1" x2="0">${STOPS}</linearGradient>`
    const [start, end] = placed(
      `<linearGradient id="g" xlink:href="#base" x2="0.5"/>${base}`,
      LINE_ENDS
    )
    expectClose(start, 1, 0)
    expectClose(end, 0.5, 0)
    const radial = fillFrom(`<radialGradient id="g" href="#base"/>${base}`)
    expect(radial).toMatchObject({ type: 'GRADIENT_RADIAL', gradientStops: [{}, {}] })
  })

  test('that refer to each other keep what they have', () => {
    const fill = fillFrom(
      `<linearGradient id="g" href="#h"/><linearGradient id="h" href="#g">${STOPS}</linearGradient>`
    )
    expect(fill.gradientStops).toHaveLength(2)
    expect(fillFrom('<linearGradient id="g" href="#g"/>').type).toBe('SOLID')
  })

  test('are left out when they have no stops', () => {
    expect(fillFrom('<linearGradient id="g"/>').type).toBe('SOLID')
  })
})
