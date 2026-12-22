import { afterEach, describe, expect, test } from 'bun:test'

import { setStage, strikeStages, type Point } from '#vue-tests/shared/input/stage'

import type { SnappingPreferences } from '@kalka/core/editor'

import type { GeometrySnapTarget } from '#vue/shared/input/snap'
import { applyNodeEditSnap } from '#vue/shared/input/vector/snap'

afterEach(strikeStages)

/** A path whose first point is dragged, beside a box whose left edge is at 100. */
function dragging(points: Point[], preferences: Partial<SnappingPreferences> = {}) {
  const vertices = points.map(([x, y]) => ({ x, y }))
  const { editor, id } = setStage({
    path: ['VECTOR', [0, 0, 80, 60], { vectorNetwork: { vertices, segments: [], regions: [] } }],
    box: ['RECTANGLE', [100, 0, 100, 100]]
  })
  Object.assign(editor.state.snappingPreferences, preferences)
  const state = {
    nodeId: id('path'),
    vertices,
    segments: [],
    selectedVertexIndices: new Set([0]),
    selectedHandles: new Set<number>(),
    hoveredHandleInfo: null
  }
  const [start] = vertices
  return {
    editor,
    /** How far the point goes when the pointer goes this far. */
    by(dx: number, dy: number): Point {
      const drag = { type: 'edit-node' as const, start, points: new Map([[0, start]]) }
      const { x, y } = applyNodeEditSnap(drag, dx, dy, editor, state)
      return [x, y]
    }
  }
}

const TWO: Point[] = [
  [10, 20],
  [80, 60]
]

describe('a dragged point of a path', () => {
  test('lands on the edge of a layer, along a guide', () => {
    const { editor, by } = dragging([[10, 20]])
    expect(by(87, 0)).toEqual([90, 0])
    expect(editor.state.snapGuides).toContainEqual({ axis: 'x', position: 100, from: 0, to: 100 })
  })

  test('lands on another point of the path, on both axes', () => {
    const { editor, by } = dragging(TWO)
    expect(by(67, 37)).toEqual([70, 40])
    const lines: GeometrySnapTarget[] = [
      { kind: 'geometry', axis: 'x', position: 80, from: 60, to: 60 },
      { kind: 'geometry', axis: 'y', position: 60, from: 80, to: 80 }
    ]
    expect(editor.state.snapGuides).toEqual(lines)
  })

  test('is caught at the same distance on screen however close the view is', () => {
    const { editor, by } = dragging(TWO)
    editor.state.zoom = 2
    expect(by(67, 0)[0]).toBe(67)
    expect(by(68, 0)[0]).toBe(70)
  })

  test('is caught only by what the preferences have on', () => {
    expect(dragging(TWO, { objects: false }).by(87, 0)[0]).toBe(87)
    expect(dragging(TWO, { geometry: false, pixelGrid: false }).by(67, 37)).toEqual([67, 37])
  })

  test('lands on a whole pixel when nothing else is on, without a guide', () => {
    const { editor, by } = dragging([[10.2, 20.4]], { geometry: false, objects: false })
    expect(by(2.2, 3.3)).toEqual([expect.closeTo(1.8), expect.closeTo(3.6)])
    expect(editor.state.snapGuides).toEqual([])
  })
})
