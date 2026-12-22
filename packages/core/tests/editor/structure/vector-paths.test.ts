import { describe, expect, test } from 'bun:test'

import { drawnStage } from '#core-tests/helpers/canvas/editor'
import { at, box, doAndUndo, stage } from '#core-tests/helpers/stage'

import type { VectorNetwork } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'

/** A path of straight lines through these points, closed and filled if it is a shape. */
function polyline(points: [x: number, y: number][], closed = false): VectorNetwork {
  const straight = { x: 0, y: 0 } satisfies Vector
  const lines = points.map((_, start) => ({
    start,
    end: (start + 1) % points.length,
    tangentStart: straight,
    tangentEnd: straight
  }))
  return {
    vertices: points.map(([x, y]) => ({ x, y })),
    segments: closed ? lines : lines.slice(0, -1),
    regions: closed ? [{ windingRule: 'NONZERO', loops: [lines.map((_, index) => index)] }] : []
  }
}

/** The selected path, and how to see it change. */
function path(network: VectorNetwork, width: number, height: number) {
  const { editor, page } = stage([])
  const { id } = editor.graph.createNode('VECTOR', page, {
    ...at(10, 10, width, height),
    vectorNetwork: network
  })
  editor.select([id])
  const look = () => {
    const { x, y, width: w, height: h, vectorNetwork } = editor.graph.getNode(id) ?? {}
    return { bounds: [x, y, w, h].map((side) => Math.round(side ?? Number.NaN)), vectorNetwork }
  }
  return { editor, look }
}

describe('a path', () => {
  test('is simplified to fewer points that draw the same shape', () => {
    const points = Array.from({ length: 64 }, (_, index): [number, number] => {
      const angle = (index / 64) * 2 * Math.PI
      return [50 + 50 * Math.cos(angle), 50 + 50 * Math.sin(angle)]
    })
    const { editor, look } = path(polyline(points, true), 100, 100)
    const { bounds, vectorNetwork } = doAndUndo(editor, look, () => {
      expect(editor.simplifyVectorSelected()).toBe(true)
    })
    expect(bounds).toEqual([10, 10, 100, 100])
    expect(vectorNetwork?.vertices.length).toBeLessThan(12)
    expect(vectorNetwork?.vertices.length).toBeGreaterThan(2)
  })

  test('is run the other way, in place', () => {
    const line: [number, number][] = [
      [0, 0],
      [20, 10]
    ]
    const { editor, look } = path(polyline(line), 20, 10)
    const { bounds, vectorNetwork } = doAndUndo(editor, look, () => {
      expect(editor.reversePathSelected()).toBe(true)
    })
    expect(bounds).toEqual([10, 10, 20, 10])
    expect(vectorNetwork?.segments).toMatchObject([{ start: 1, end: 0 }])
  })
})

test.each([
  [5, at(15, 25, 50, 30)],
  [-5, at(25, 35, 30, 10)]
])('a path offset by %p is drawn right above the shape, and selected', async (offset, place) => {
  const { editor, select, selected, result, stack } = await drawnStage(
    box('Shape', at(20, 30, 40, 20)),
    box('Above', at(0, 0))
  )
  select('Shape')
  expect(editor.offsetPathSelected({ offset, join: 'MITER' })).toBe(true)
  const { type, name, ...made } = result()
  expect(type).toBe('VECTOR')
  for (const side of ['x', 'y', 'width', 'height'] as const)
    expect(made[side]).toBeCloseTo(place[side])
  expect(stack()).toEqual(['Shape', name, 'Above'])
  editor.undoAction()
  expect([stack(), selected()]).toEqual([['Shape', 'Above'], ['Shape']])
})
