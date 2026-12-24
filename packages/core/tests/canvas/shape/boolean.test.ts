import { describe, expect, test } from 'bun:test'

import { INK, line, RED, solid, withStage, type Stage } from '#core-tests/helpers/canvas/stage'

import { createDefaultNode, type NodeType, type SceneNode } from '@kalka/scene-graph'
import { parseSVGPath } from '@kalka/scene-graph/parse-path'

import { booleanOperationOutline, makeBooleanOperationPath } from '#core/canvas/boolean'

type Operation = SceneNode['booleanOperation']
type Shape = [type: NodeType, props: Partial<SceneNode>]

const square = (x: number, width = 60, props: Partial<SceneNode> = {}): Shape => [
  'RECTANGLE',
  { x, width, height: 60, ...props }
]

function combine(
  stage: Stage,
  booleanOperation: Operation,
  shapes: Shape[],
  parentId = stage.pageId
) {
  const size = { width: 100, height: 60, fills: [solid(RED)] }
  const layer = stage.add('BOOLEAN_OPERATION', { ...size, booleanOperation }, parentId)
  for (const [type, props] of shapes) stage.add(type, props, layer.id)
  return layer
}

/** The box around the outline of a boolean: left, top, right and bottom. */
function bounds({ renderer, graph }: Stage, layer: SceneNode) {
  const path = makeBooleanOperationPath({ r: renderer, graph }, layer)
  const sides = path && [...path.getBounds()].map((side) => Math.round(side * 10) / 10)
  path?.delete()
  return sides
}

describe('the outline of two shapes', () => {
  const half = { arcData: { startingAngle: 0, endingAngle: Math.PI, innerRadius: 0 } }
  const strokes = [line(INK, 10)]

  test.each<[string, Operation, Shape[], number[]]>([
    ['joined', 'UNION', [square(0), square(40)], [0, 0, 100, 60]],
    ['one cut from the other', 'SUBTRACT', [square(0), square(40)], [0, 0, 40, 60]],
    ['where both are', 'INTERSECT', [square(0), square(40)], [40, 0, 60, 60]],
    ['where only one is', 'EXCLUDE', [square(0), square(40)], [0, 0, 100, 60]],
    [
      'one of them mirrored',
      'INTERSECT',
      [square(0), square(40, 60, { flipX: true })],
      [40, 0, 60, 60]
    ],
    [
      'the lower halves of two circles',
      'UNION',
      [0, 40].map((x) => ['ELLIPSE', { x, width: 60, height: 60, ...half }]),
      [0, 30, 100, 60]
    ]
  ])('%s', async (_, operation, shapes, sides) => {
    await withStage((stage) => {
      expect(bounds(stage, combine(stage, operation, shapes))).toEqual(sides)
    })
  })

  test('excluded has a hole where both are', async () => {
    const drawing = await withStage((stage) => {
      combine(stage, 'EXCLUDE', [square(0), square(40)])
      return stage.draw()
    })
    expect([20, 50, 80].map((x) => drawing.alpha(x, 30))).toEqual([255, 0, 255])
  })

  test('is as wide as the strokes of lines', async () => {
    await withStage((stage) => {
      const lines = [0, 30].map((x): Shape => ['LINE', { x, width: 50, height: 0, strokes }])
      expect(bounds(stage, combine(stage, 'UNION', lines))).toEqual([0, -5, 80, 5])
    })
  })

  test('holds the outline of a boolean inside it', async () => {
    await withStage((stage) => {
      const outer = combine(stage, 'UNION', [square(0)])
      const inner = combine(stage, 'SUBTRACT', [square(0), square(30)], outer.id)
      stage.graph.updateNode(inner.id, { x: 50 })
      expect(bounds(stage, outer)).toEqual([0, 0, 80, 60])
    })
  })

  test('is written as SVG, in the space of the boolean', async () => {
    await withStage((stage) => {
      const layer = combine(stage, 'SUBTRACT', [square(0), square(40)])
      stage.graph.updateNode(layer.id, { x: 500, y: 90 })
      const { d } = booleanOperationOutline({ r: stage.renderer, graph: stage.graph }, layer) ?? {
        d: ''
      }
      const { vertices } = parseSVGPath(d)
      const corners = new Set(vertices.map(({ x, y }) => `${x} ${y}`))
      expect([...corners].sort()).toEqual(['0 0', '0 60', '40 0', '40 60'])
    })
  })

  test('is the one of the file when there are no shapes to combine', async () => {
    await withStage(({ ck, renderer, graph }) => {
      const builder = new ck.PathBuilder()
      builder.addRect(ck.LTRBRect(3, 4, 13, 24))
      const saved = builder.detachAndDelete()
      renderer.paths.fillGeometry = () => [saved]
      const empty = createDefaultNode(() => 'empty', 'BOOLEAN_OPERATION', {
        booleanOperation: 'UNION'
      })
      const path = makeBooleanOperationPath({ r: renderer, graph }, empty)
      expect([...(path?.getBounds() ?? [])]).toEqual([3, 4, 13, 24])
      path?.delete()
      saved.delete()
    })
  })
})

describe('every operation draws', () => {
  const ring = { arcData: { startingAngle: 0, endingAngle: 5, innerRadius: 0.3 } }
  const triangle = { vectorNetwork: parseSVGPath('M0 60 L30 0 L60 60 Z') }

  test.each<[string, NodeType, Partial<SceneNode>]>([
    ['rectangles', 'RECTANGLE', {}],
    ['rounded rectangles', 'RECTANGLE', { cornerRadius: 15 }],
    ['ellipses', 'ELLIPSE', {}],
    ['rings with a gap', 'ELLIPSE', ring],
    ['thick lines', 'LINE', { height: 0, y: 20, strokes: [line(INK, 14)] }],
    ['polygons', 'POLYGON', { pointCount: 6 }],
    ['stars', 'STAR', { pointCount: 5 }],
    ['vectors', 'VECTOR', triangle]
  ])('%s', async (_, type, props) => {
    const areas = await withStage((stage) =>
      (['UNION', 'SUBTRACT', 'INTERSECT', 'EXCLUDE'] as const).map((operation) => {
        const shapes = [0, 25].map((x): Shape => [type, { x, width: 60, height: 60, ...props }])
        const layer = combine(stage, operation, shapes)
        const area = stage.draw().count(([, , , alpha]) => alpha > 127)
        stage.graph.deleteNode(layer.id)
        return area
      })
    )
    const [union, subtract, intersect, exclude] = areas
    for (const area of areas) expect(area).toBeGreaterThan(50)
    // What only one has and what both have make up the whole, but for the pixels along the edges.
    const edges = union * 0.12
    expect(Math.abs(union - intersect - exclude)).toBeLessThan(edges)
    expect(subtract).toBeLessThan(exclude)
  })
})
