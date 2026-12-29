import { describe, expect, test } from 'bun:test'

import { outline } from '#core-tests/helpers/canvas/exported'
import {
  arrangements,
  curve,
  leaves,
  line as edge,
  nestedLoops,
  network,
  square,
  squareWithTail
} from '#core-tests/vector/networks'
import { chunk } from 'es-toolkit'

import { SceneGraph, type GeometryPath, type SceneNode, type Stroke } from '@kalka/scene-graph'
import { lineEndNetwork } from '@kalka/scene-graph/arrow-caps'

import { renderNodeSVGElement } from '#core/io/formats/svg/export'
import type { SVGNode } from '#core/io/formats/svg/node'

const STOPS = [
  { color: { r: 1, g: 0, b: 0, a: 1 }, position: 0 },
  { color: { r: 0, g: 0, b: 1, a: 1 }, position: 1 }
]
const IDENTITY = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }

function gradientStroke(type: Stroke['type'], extra: Partial<Stroke> = {}): Stroke {
  return {
    type,
    color: { r: 0, g: 0, b: 0, a: 1 },
    gradientStops: STOPS,
    gradientTransform: IDENTITY,
    weight: 10,
    visible: true,
    opacity: 1,
    align: 'CENTER',
    ...extra
  }
}

/** A layer exported as SVG, read back as its elements. */
class Exported {
  readonly elements: SVGNode[] = []

  constructor(root: SVGNode) {
    const walk = (node: SVGNode) => {
      this.elements.push(node)
      for (const child of node.children) if (typeof child !== 'string') walk(child)
    }
    walk(root)
  }

  all(tag: string): SVGNode[] {
    return this.elements.filter((element) => element.tag === tag)
  }

  one(tag: string): SVGNode {
    const found = this.all(tag).at(0)
    if (!found) throw new Error(`Expected <${tag}>`)
    return found
  }

  /** The paint server a `url(#id)` paint names. */
  server(paint: string | number | undefined): SVGNode | undefined {
    const id = /^url\(#(.+)\)$/.exec(String(paint))?.[1]
    return this.elements.find((element) => element.attrs.id === id)
  }

  /** The element drawn inside the group that clips or masks with `attr`. */
  inside(attr: 'clip-path' | 'mask', tag: string): SVGNode | undefined {
    return this.all('g')
      .filter((group) => attr in group.attrs)
      .flatMap((group) => group.children)
      .find((child): child is SVGNode => typeof child !== 'string' && child.tag === tag)
  }
}

function exportLayer(type: SceneNode['type'], fields: Partial<SceneNode>): Exported {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const node = graph.createNode(type, page.id, { fills: [], ...fields })
  const svg = renderNodeSVGElement(graph, node, { idPrefix: 'layer-' })
  if (!svg) throw new Error('Expected an SVG')
  return new Exported(svg)
}

const HORIZONTAL_PATH = {
  vertices: [
    { x: 0, y: 0 },
    { x: 100, y: 0 }
  ],
  segments: [{ start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }],
  regions: []
}

describe('SVG export strokes', () => {
  test('a gradient stroke paints with its gradient, laid on the layer even when it has no height', () => {
    const doc = exportLayer('VECTOR', {
      width: 100,
      height: 0,
      vectorNetwork: HORIZONTAL_PATH,
      strokes: [gradientStroke('GRADIENT_LINEAR')]
    })
    const server = doc.server(doc.one('path').attrs.stroke)
    expect(server?.tag).toBe('linearGradient')
    // A bounding box without height draws no bounding-box paint; the layer's box always does.
    expect(server?.attrs.gradientUnits).toBe('userSpaceOnUse')
  })

  test('angular and diamond strokes paint with a pattern, which SVG has no gradient for', () => {
    for (const type of ['GRADIENT_ANGULAR', 'GRADIENT_DIAMOND'] as const) {
      const doc = exportLayer('RECTANGLE', {
        width: 50,
        height: 50,
        strokes: [gradientStroke(type)]
      })
      const server = doc.server(doc.one('rect').attrs.stroke)
      expect(server?.tag).toBe('pattern')
      expect(server && new Exported(server).all('path').length).toBeGreaterThan(3)
    }
  })

  test('corners are cut at the miter limit of the layer', () => {
    const star = (fields: Partial<SceneNode>) =>
      exportLayer('STAR', {
        width: 50,
        height: 50,
        strokes: [gradientStroke('SOLID')],
        ...fields
      }).one('polygon').attrs
    expect(star({})['stroke-miterlimit']).toBeUndefined()
    expect(star({ strokeMiterLimit: 12 })['stroke-miterlimit']).toBe(12)
    expect(star({ strokeMiterLimit: 0 })['stroke-miterlimit']).toBe(1)
    const round = star({ strokeJoin: 'ROUND', strokeMiterLimit: 12 })
    expect(round['stroke-linejoin']).toBe('round')
    expect(round['stroke-miterlimit']).toBeUndefined()
  })

  test('a segment beside a closed shape is stroked, and not filled', () => {
    const straight = { x: 0, y: 0 }
    const joins = [
      [0, 1],
      [1, 2],
      [2, 0],
      [3, 4]
    ]
    const doc = exportLayer('VECTOR', {
      width: 60,
      height: 20,
      fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 1, a: 1 }, visible: true, opacity: 1 }],
      strokes: [gradientStroke('SOLID')],
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 20, y: 0 },
          { x: 20, y: 20 },
          { x: 40, y: 10 },
          { x: 60, y: 10 }
        ],
        segments: joins.map(([start, end]) => ({
          start,
          end,
          tangentStart: straight,
          tangentEnd: straight
        })),
        regions: [{ windingRule: 'NONZERO', loops: [[0, 1, 2]] }]
      }
    })
    const [closed, loose] = doc.all('path')
    expect(closed.attrs).toMatchObject({ d: 'M0 0L20 0L20 20L0 0Z', fill: '#0000FF' })
    expect(loose.attrs).toMatchObject({ d: 'M40 10L60 10', fill: 'none', stroke: '#000000' })
  })

  test('arrow caps draw arrowheads in the stroke paint at both open ends', () => {
    const doc = exportLayer('VECTOR', {
      width: 100,
      height: 0,
      strokeCap: 'ARROW_EQUILATERAL',
      vectorNetwork: HORIZONTAL_PATH,
      strokes: [gradientStroke('GRADIENT_LINEAR')]
    })
    const shaft = doc.one('path').attrs.stroke
    const heads = doc.all('polygon')
    expect(heads).toHaveLength(2)
    for (const head of heads) expect(head.attrs.fill).toBe(shaft)
  })

  test('a line with open arrow caps draws two stroked wings per end', () => {
    const doc = exportLayer('LINE', {
      width: 100,
      height: 0,
      strokeCap: 'ARROW_LINES',
      strokes: [{ ...gradientStroke('SOLID'), color: { r: 0, g: 0.5, b: 0, a: 1 } }]
    })
    expect(doc.all('line')).toHaveLength(5)
  })

  test('an arrow drawn with the Arrow tool has a head on its end only', () => {
    const doc = exportLayer('LINE', {
      width: 100,
      height: 0,
      strokeCap: 'NONE',
      vectorNetwork: lineEndNetwork(100, 0, { end: 'ARROW_EQUILATERAL' }),
      strokes: [{ ...gradientStroke('SOLID'), color: { r: 0, g: 0.5, b: 0, a: 1 } }]
    })
    const head = doc.one('polygon')
    expect(head.attrs.points).toStartWith('100,0')
  })

  test('an inside stroke is clipped to the shape and an outside one masked away from it', () => {
    const inside = exportLayer('RECTANGLE', {
      width: 40,
      height: 40,
      strokes: [{ ...gradientStroke('SOLID'), align: 'INSIDE' }]
    })
    expect(inside.inside('clip-path', 'rect')?.attrs['stroke-width']).toBe(20)

    const outside = exportLayer('ELLIPSE', {
      width: 40,
      height: 40,
      strokes: [{ ...gradientStroke('SOLID'), align: 'OUTSIDE' }]
    })
    expect(outside.inside('mask', 'ellipse')?.attrs['stroke-width']).toBe(20)
  })
})

type Corner = [x: number, y: number]

/** A closed loop of corners as a file saves it. */
const saved = (corners: Corner[]): GeometryPath => ({
  windingRule: 'NONZERO',
  commandsBlob: outline(corners)
})

const box = (left: number, top: number, right: number, bottom: number): Corner[] => [
  [left, top],
  [right, top],
  [right, bottom],
  [left, bottom]
]

/** How often straight subpaths, each closed as a fill closes it, go round a point. */
function windingAt(data: string, [x, y]: Corner): number {
  let turns = 0
  for (const subpath of data.split('M').slice(1)) {
    const numbers = subpath.replaceAll(/[LZ]/g, ' ').trim().split(/ +/).map(Number)
    const corners = chunk(numbers, 2)
    for (const [index, [fromX, fromY]] of corners.entries()) {
      const [toX, toY] = corners[(index + 1) % corners.length]
      if (fromY > y === toY > y) continue
      if (fromX + ((y - fromY) / (toY - fromY)) * (toX - fromX) > x) turns += toY > fromY ? 1 : -1
    }
  }
  return turns
}

describe('the side of a closed vector its stroke is on', () => {
  const BLUE = {
    type: 'SOLID',
    color: { r: 0, g: 0, b: 1, a: 1 },
    visible: true,
    opacity: 1
  } as const
  const SQUARE = 'M0 0L10 0L10 10L0 10L0 0Z'
  const at = (align: Stroke['align'], extra: Partial<Stroke> = {}) => [
    gradientStroke('SOLID', { align, weight: 4, ...extra })
  ]
  const vector = (fields: Partial<SceneNode>) =>
    exportLayer('VECTOR', { width: 10, height: 10, ...fields })
  const pathsIn = (doc: Exported, tag: string) =>
    doc.all(tag).flatMap((holder) => new Exported(holder).all('path'))
  /** Paths drawn with a stroke, wherever they are. */
  const stroked = (doc: Exported) => doc.all('path').filter(({ attrs }) => 'stroke-width' in attrs)

  test('inside, it is doubled and clipped to the shape', () => {
    const doc = vector({ vectorNetwork: square(), strokes: at('INSIDE') })
    expect(doc.inside('clip-path', 'path')?.attrs).toMatchObject({ d: SQUARE, 'stroke-width': 8 })
    expect(pathsIn(doc, 'clipPath').map(({ attrs }) => attrs.d)).toEqual([SQUARE])
    expect(stroked(doc)).toHaveLength(1)
  })

  test('outside, it is doubled and masked away from the shape', () => {
    const doc = vector({ vectorNetwork: square(), strokes: at('OUTSIDE') })
    expect(doc.inside('mask', 'path')?.attrs).toMatchObject({ d: SQUARE, 'stroke-width': 8 })
    expect(pathsIn(doc, 'mask')[0].attrs).toMatchObject({ d: SQUARE, fill: '#000000' })
    expect(stroked(doc)).toHaveLength(1)
  })

  test('a pointed corner outside is not cut off by the mask', () => {
    const spike = network(
      [
        [0, 0],
        [40, 5],
        [0, 10]
      ],
      [edge(0, 1), edge(1, 2), edge(2, 0)],
      [0, 1, 2]
    )
    const doc = vector({
      width: 40,
      vectorNetwork: spike,
      strokeMiterLimit: 12,
      strokes: at('OUTSIDE')
    })
    const { x, width } = doc.one('mask').attrs
    // The tip is over eight weights from the corner at 40.
    expect(Number(x) + Number(width)).toBeGreaterThan(40 + 8 * 4)
  })

  test('a hole is left out of the fill, the clip and the mask alike', () => {
    const hole = network(
      [...box(0, 0, 100, 100), ...box(25, 25, 75, 75)],
      [0, 4].flatMap((first) => [0, 1, 2, 3].map((i) => edge(first + i, first + ((i + 1) % 4))))
    )
    hole.regions = [
      {
        windingRule: 'EVENODD',
        loops: [
          [0, 1, 2, 3],
          [4, 5, 6, 7]
        ]
      }
    ]
    const fields = { vectorNetwork: hole, fills: [BLUE] }
    const inside = vector({ ...fields, strokes: at('INSIDE') })
    expect(pathsIn(inside, 'clipPath')[0].attrs['clip-rule']).toBe('evenodd')
    const outside = vector({ ...fields, strokes: at('OUTSIDE') })
    expect(pathsIn(outside, 'mask')[0].attrs['fill-rule']).toBe('evenodd')
    for (const doc of [inside, outside]) {
      const fill = doc.all('path').find(({ attrs }) => attrs.fill === '#0000FF')
      expect(fill?.attrs['fill-rule']).toBe('evenodd')
    }
  })

  test.each(['INSIDE', 'OUTSIDE'] as const)(
    '%s, the fill bends as the stroke does where a curve is walked backwards',
    (align) => {
      const lens = network(
        [
          [0, 20],
          [40, 20]
        ],
        [curve(0, 1, [10, -20], [-10, -20]), curve(0, 1, [10, 20], [-10, 20])],
        [0, 1]
      )
      const across = 'M0 20C10 0 30 0 40 20C30 40 10 40 0 20Z'
      const around = 'M40 20C30 40 10 40 0 20C10 0 30 0 40 20Z'
      const cases = [
        { vectorNetwork: lens, fill: across, edge: across },
        {
          vectorNetwork: { ...lens, regions: [] },
          fill: around,
          edge: around
        }
      ]
      for (const { vectorNetwork, ...expected } of cases) {
        const fields = { width: 40, height: 40, vectorNetwork, fills: [BLUE] }
        const doc = vector({ ...fields, strokes: at(align) })
        const filled = doc.all('path').find(({ attrs }) => attrs.fill === '#0000FF')
        expect({ fill: filled?.attrs.d, edge: stroked(doc)[0].attrs.d }).toEqual(expected)
      }
    }
  )

  test('two shapes in one vector are each stroked inside', () => {
    const fillGeometry = [saved(box(0, 0, 10, 10)), saved(box(20, 0, 30, 10))]
    const doc = vector({ width: 30, fillGeometry, strokes: at('INSIDE') })
    expect(stroked(doc)).toHaveLength(2)
    expect(pathsIn(doc, 'clipPath')).toHaveLength(2)
  })

  test('an open path stays centered, with its arrowheads', () => {
    for (const align of ['INSIDE', 'OUTSIDE'] as const) {
      const strokeCap = 'ARROW_EQUILATERAL'
      const doc = vector({ vectorNetwork: HORIZONTAL_PATH, strokeCap, strokes: at(align) })
      expect(doc.one('path').attrs['stroke-width']).toBe(4)
      expect(doc.all('polygon')).toHaveLength(2)
      expect([...doc.all('mask'), ...doc.all('clipPath')]).toBeEmpty()
    }
  })

  test('a loose segment beside a square is centered while the square is not', () => {
    const both = square()
    both.vertices.push({ x: 20, y: 5 }, { x: 40, y: 5 })
    both.segments.push(edge(4, 5))
    const doc = vector({ width: 40, vectorNetwork: both, strokes: at('OUTSIDE') })
    const drawn = stroked(doc).map(({ attrs }) => [attrs.d, attrs['stroke-width']])
    expect(drawn).toEqual([
      [SQUARE, 8],
      ['M20 5L40 5', 4]
    ])
  })

  test.each(['INSIDE', 'OUTSIDE'] as const)(
    '%s, loops in loops go the way they do in the fill, which decides on holes',
    (align) => {
      for (const { vectorNetwork, isHole } of nestedLoops()) {
        const fields = { width: 80, height: 80, vectorNetwork, fills: [BLUE] }
        const doc = vector({ ...fields, strokes: at(align) })
        const filled = doc.all('path').find(({ attrs }) => attrs.fill === '#0000FF')
        const cut = pathsIn(doc, align === 'INSIDE' ? 'clipPath' : 'mask')[0]
        const turns = [filled, cut].map((path) => windingAt(String(path?.attrs.d), [24, 40]))
        expect(turns[0]).toBe(turns[1])
        expect(turns[0] === 0).toBe(isHole)
      }
    }
  )

  test.each([
    ['at two corners', edge(2, 5)],
    ['at the same corner', edge(0, 5)]
  ])('a square with two tails %s is filled up to its edges, in any order', (_, second) => {
    const { vertices, segments } = squareWithTail(0, [-30, 41])
    const orders = [
      [0, 1, 2, 3, 4, 5],
      [4, 5, 0, 1, 2, 3],
      [2, 4, 0, 5, 3, 1]
    ]
    for (const order of orders) {
      const vectorNetwork = {
        vertices: [...vertices, { x: 70, y: 21 }],
        segments: order.map((index) => [...segments, second][index]),
        regions: []
      }
      const fields = { width: 40, height: 40, vectorNetwork, fills: [BLUE] }
      const doc = vector({ ...fields, strokes: at('INSIDE') })
      const fill = doc.all('path').find(({ attrs }) => attrs.fill === '#0000FF')
      const turns = (points: Corner[]) =>
        points.map((point) => Math.abs(windingAt(String(fill?.attrs.d), point)))
      expect(turns(box(2, 3, 38, 37))).toEqual([1, 1, 1, 1])
      expect(turns(box(-9, 21, 49, 22))).toEqual([0, 0, 0, 0])
    }
  })

  test.each([0, 1, 2, 3])('a tail at corner %i of a square is centered', (corner) => {
    const both = squareWithTail(corner)
    const shuffled = { ...both, segments: [4, 2, 0, 3, 1].map((index) => both.segments[index]) }
    for (const vectorNetwork of [both, shuffled]) {
      for (const align of ['INSIDE', 'OUTSIDE'] as const) {
        const doc = vector({ width: 60, height: 40, vectorNetwork, strokes: at(align) })
        const drawn = stroked(doc).map(({ attrs }) => attrs['stroke-width'])
        expect(drawn).toEqual([8, 4])
        const { x, y } = both.vertices[corner]
        expect(stroked(doc)[1].attrs.d).toBe(`M${x} ${y}L60 -20`)
      }
    }
  })

  test('two curves that share a point are clipped and masked as two loops', () => {
    for (const vectorNetwork of arrangements(leaves())) {
      const doc = vector({ width: 80, height: 40, vectorNetwork, strokes: at('OUTSIDE') })
      const drawn = String(doc.inside('mask', 'path')?.attrs.d)
      expect(drawn.match(/[A-Z]/g)?.join('')).toBe('MCCZMCCZ')
      expect(drawn).not.toContain('L')
      expect(pathsIn(doc, 'mask')[0].attrs.d).toBe(drawn)
    }
  })

  test('open lines that cross are one path, so opacity shows no darker patch', () => {
    const crossed = square()
    crossed.vertices.push({ x: 2, y: 5 }, { x: 8, y: 5 }, { x: 5, y: 2 }, { x: 5, y: 8 })
    crossed.segments.push(edge(4, 5), edge(6, 7))
    const doc = vector({ vectorNetwork: crossed, strokes: at('INSIDE', { opacity: 0.5 }) })
    expect(stroked(doc).map(({ attrs }) => attrs.d)).toEqual([SQUARE, 'M2 5L8 5M5 2L5 8'])
  })

  test('the mask is the bare shape, whatever paints its paths have', () => {
    const own = { ...saved(box(0, 0, 10, 10)), fills: [BLUE, { ...BLUE, opacity: 0.2 }] }
    const doc = vector({ fillGeometry: [own], strokes: at('OUTSIDE') })
    expect(pathsIn(doc, 'mask').map(({ attrs }) => attrs.fill)).toEqual(['#000000'])
    expect(stroked(doc)).toHaveLength(1)
  })

  test('a stroke outline the file saved is not drawn a second time', () => {
    const fields = {
      fillGeometry: [saved(box(0, 0, 10, 10))],
      strokeGeometry: [saved(box(-2, -2, 12, 12))]
    }
    const paths = (align: Stroke['align']) =>
      vector({ ...fields, strokes: at(align) })
        .all('path')
        .map(({ attrs }) => attrs.d)
    expect(paths('CENTER')).toContain('M-2 -2L12 -2L12 12L-2 12Z')
    expect(paths('OUTSIDE')).not.toContain('M-2 -2L12 -2L12 12L-2 12Z')
    expect(paths('INSIDE')).not.toContain('M-2 -2L12 -2L12 12L-2 12Z')
  })

  test('dashes, a gradient and opacity stay on the doubled stroke', () => {
    const looks: Partial<Stroke> = { align: 'INSIDE', dashPattern: [6, 3], opacity: 0.5 }
    const strokes = [gradientStroke('GRADIENT_LINEAR', looks)]
    const doc = vector({ vectorNetwork: square(), strokes })
    const attrs = doc.inside('clip-path', 'path')?.attrs
    expect(attrs).toMatchObject({ 'stroke-dasharray': '6 3', 'stroke-opacity': 0.5 })
    expect(doc.server(attrs?.stroke)?.tag).toBe('linearGradient')
  })
})
