import { describe, expect, test } from 'bun:test'

import {
  computeDescendantVisualBounds,
  computeVisualBounds,
  geometryBlobBounds,
  geometryCommandCoordCount,
  nodeVisualBounds,
  type VisualBoundsNode
} from '#scene-graph/geometry'
import type { Vector } from '#scene-graph/primitives'

import { box, effect, pathBlob, stroke } from './layers'

const atOrigin = () => ({ x: 0, y: 0 })

function painted(overrides: Partial<VisualBoundsNode>) {
  return computeVisualBounds([box('layer', overrides)], atOrigin)
}

function descendants(
  layers: VisualBoundsNode[],
  places: Record<string, Vector> = {},
  roots = [layers[0].id]
) {
  const byId = new Map(layers.map((layer) => [layer.id, layer]))
  return computeDescendantVisualBounds(
    roots,
    (id) => byId.get(id),
    (id) => places[id] ?? atOrigin()
  )
}

describe('what a layer paints outside its box', () => {
  test('a stroke reaches out by its share outside the edge, the widest one counting', () => {
    const reach = (...strokes: Parameters<typeof stroke>[]) =>
      -painted({ strokes: strokes.map((args) => stroke(...args)) }).x
    expect(reach(['OUTSIDE', 10])).toBe(10)
    expect(reach(['CENTER', 10])).toBe(5)
    expect(reach(['INSIDE', 10])).toBe(-0)
    expect(reach(['OUTSIDE', 10, false])).toBe(-0)
    expect(reach(['OUTSIDE', 2], ['CENTER', 8], ['INSIDE', 40])).toBe(4)
  })

  test('shadows reach further the way they fall, each side keeping its furthest', () => {
    const effects = [
      effect('DROP_SHADOW', 5, { x: 10, y: 0 }),
      effect('DROP_SHADOW', 3, { x: -10, y: 0 })
    ]
    expect(painted({ effects })).toEqual({ x: -13, y: -5, width: 128, height: 60 })
  })

  test('a blur spills but an inner shadow or a hidden effect does not', () => {
    const still = { x: 0, y: 0 }
    expect(painted({ effects: [effect('LAYER_BLUR', 20, still)] }).width).toBe(140)
    expect(painted({ effects: [effect('INNER_SHADOW', 20, still)] }).width).toBe(100)
    const hidden = { ...effect('LAYER_BLUR', 20, still), visible: false }
    expect(painted({ effects: [hidden] }).width).toBe(100)
  })

  test('strokes and shadows add up, on the turned box', () => {
    const bounds = painted({
      rotation: 90,
      strokes: [stroke('OUTSIDE', 5)],
      effects: [effect('DROP_SHADOW', 10, { x: 3, y: 3 })]
    })
    expect(bounds.width).toBeCloseTo(50 + 15 + 18, 9)
    expect(bounds.height).toBeCloseTo(100 + 15 + 18, 9)
  })

  test('no layer gives an empty box', () => {
    expect(computeVisualBounds([], atOrigin)).toEqual({ x: 0, y: 0, width: 0, height: 0 })
  })
})

describe('path outlines', () => {
  test('take every point of each command, control points included', () => {
    const path = pathBlob([1, 0, 0], [2, 4, 1], [3, 9, -2, 5, 5], [4, 1, 1, -3, 2, 6, 8], [0])
    expect(geometryBlobBounds([path])).toEqual({ x: -3, y: -2, width: 12, height: 10 })
  })

  test('stop at a cut-off or unknown command', () => {
    const cut = { commandsBlob: pathBlob([1, 1, 1], [2, 50, 50]).commandsBlob.subarray(0, 14) }
    expect(geometryBlobBounds([cut])).toEqual({ x: 1, y: 1, width: 0, height: 0 })
    const unknown = pathBlob([1, 1, 1], [9], [2, 50, 50])
    expect(geometryBlobBounds([unknown])).toEqual({ x: 1, y: 1, width: 0, height: 0 })
    expect(geometryCommandCoordCount(9)).toBeNull()
  })

  test('without a point there is no box', () => {
    expect(geometryBlobBounds([])).toBeNull()
    expect(geometryBlobBounds([pathBlob([0])])).toBeNull()
  })

  test('turn and flip with their layer', () => {
    const fillGeometry = [pathBlob([1, -20, 10], [2, 0, 10])]
    const place = () => ({ x: 1000, y: 0 })
    expect(nodeVisualBounds(box('v', { fillGeometry }), place).minX).toBe(980)
    expect(nodeVisualBounds(box('v', { fillGeometry, flipX: true }), place).maxX).toBe(1120)
    const turned = nodeVisualBounds(box('v', { fillGeometry, rotation: 180 }), place)
    expect(turned.maxX).toBeCloseTo(1120, 9)
  })

  test('a stroke outline counts only when a visible stroke leaves the box', () => {
    const strokeGeometry = [pathBlob([1, -8, -8], [2, 108, 58])]
    const minX = (align: 'INSIDE' | 'OUTSIDE') =>
      nodeVisualBounds(box('v', { strokeGeometry, strokes: [stroke(align, 1)] }), atOrigin).minX
    expect(minX('INSIDE')).toBe(0)
    expect(minX('OUTSIDE')).toBe(-8)
  })
})

describe('underlined text', () => {
  test('reaches below its box by the line and its offset', () => {
    const text = { type: 'TEXT', fontSize: 32, height: 23 }
    const bottom = (overrides: Partial<VisualBoundsNode>) =>
      nodeVisualBounds(box('t', { ...text, ...overrides }), atOrigin).maxY
    expect(bottom({ textDecoration: 'NONE' })).toBe(23)
    const line = { textUnderlineOffset: 5, textDecorationThickness: 2 }
    expect(bottom({ textDecoration: 'UNDERLINE', ...line })).toBeCloseTo(23 + 7 + 32 * 0.35, 9)
    expect(bottom({ textDecoration: 'UNDERLINE' })).toBeCloseTo(23 + 32 * 0.53 + 2, 9)
  })
})

describe('layers with what they hold', () => {
  test('cover children that stick out, arrowheads included', () => {
    const line = box('line', {
      type: 'LINE',
      height: 0,
      strokeCap: 'ARROW_EQUILATERAL',
      strokes: [stroke('CENTER', 4)]
    })
    expect(descendants([box('root', { childIds: ['line'] }), line])?.minY).toBe(-18)
  })

  test('skip hidden layers with their children', () => {
    const layers = [
      box('root', { childIds: ['hidden'] }),
      box('hidden', { visible: false, childIds: ['inside'] }),
      box('inside')
    ]
    const places = { inside: { x: 500, y: 0 } }
    expect(descendants(layers, places)?.maxX).toBe(100)
    expect(descendants(layers, places, ['hidden', 'missing'])).toBeNull()
  })

  test('stop at the box of each frame that clips, through nested ones', () => {
    const layers = [
      box('root', { clipsContent: true, childIds: ['row', 'side'] }),
      box('row', { clipsContent: true, childIds: ['cell'] }),
      box('cell'),
      box('side')
    ]
    const places = { row: { x: 0, y: 120 }, cell: { x: 0, y: 0 }, side: { x: 60, y: 10 } }
    expect(descendants(layers, places)).toEqual({ minX: 0, minY: 0, maxX: 100, maxY: 50 })
  })

  test('a group does not clip even when it says so', () => {
    const layers = [box('g', { type: 'GROUP', clipsContent: true, childIds: ['out'] }), box('out')]
    expect(descendants(layers, { out: { x: 300, y: 0 } })?.maxX).toBe(400)
  })
})
