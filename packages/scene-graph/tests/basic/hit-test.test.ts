import { describe, expect, test } from 'bun:test'

import type { Fill } from '@kalka/scene-graph'

import { at, box, component, frame, group, type Sketch, stage } from '../helpers/stage'

const RED: Fill[] = [
  { type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }
]

/** The name of the layer hit at each point. */
function hits(points: [x: number, y: number][], ...sketches: Sketch[]) {
  const { graph, page } = stage(...sketches)
  return points.map(([x, y]) => graph.hitTest({ x, y }, page)?.name ?? null)
}

describe('what a point hits', () => {
  test('is the shape under it', () => {
    expect(
      hits(
        [
          [35, 35],
          [200, 200]
        ],
        box('Box', at(10, 10, 50))
      )
    ).toEqual(['Box', null])
  })

  test('is a frame only where it has a fill', () => {
    const point: [number, number][] = [[100, 100]]
    expect(hits(point, frame('Clear', { ...at(0, 0, 200), fills: [] }))).toEqual([null])
    expect(hits(point, frame('Red', { ...at(0, 0, 200), fills: RED }))).toEqual(['Red'])
  })

  test('is a group through its layers, and nothing between them', () => {
    expect(
      hits(
        [
          [20, 20],
          [201, 200]
        ],
        group('Group', at(0, 0, 200), box('In it', at(10, 10, 30)))
      )
    ).toEqual(['Group', null])
  })

  test('is an instance through its layers, and nothing where it has no fill', () => {
    const s = stage(
      component('Button', { ...at(0, 0, 200), fills: [] }, box('Label', at(10, 10, 30)))
    )
    s.instance('Button', { x: 300, name: 'Instance' })
    expect(s.graph.hitTest({ x: 320, y: 20 }, s.page)?.name).toBe('Instance')
    expect(s.graph.hitTest({ x: 450, y: 150 }, s.page)).toBeNull()
  })

  test('is not the part of a layer that its frame cuts off', () => {
    expect(
      hits(
        [
          [75, 75],
          [150, 150]
        ],
        frame(
          'Frame',
          { ...at(0, 0), clipsContent: true, fills: [] },
          box('Large', at(50, 50, 200))
        )
      )
    ).toEqual(['Large', null])
  })

  test.each([
    ['a hidden layer', { visible: false }, null],
    ['a locked one, which can still be selected', { locked: true }, 'Box'],
    ['one that opacity makes invisible, but that is still there', { opacity: 0 }, 'Box']
  ])('looks at %s', (_, fields, expected) => {
    expect(hits([[50, 50]], box('Box', { ...at(0, 0), fills: RED, ...fields }))).toEqual([expected])
  })
})
