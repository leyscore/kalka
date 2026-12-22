import { describe, expect, test } from 'bun:test'

import { getWorldMatrix, type SceneNode, TransformMatrix } from '@kalka/scene-graph'

import { at, box, frame, stage, type Stage } from './helpers/stage'

/** Where the four corners of a layer are on the page, to a millionth of a pixel. */
function corners({ graph, layer }: Stage, name: string) {
  const node = layer(name)
  const { width, height } = node
  const inside = [0, 0, width, 0, width, height, 0, height]
  const points = TransformMatrix.mapPoints(getWorldMatrix(node, graph), inside)
  return points.map((value) => Math.round(value * 1e6) / 1e6 + 0)
}

const TURNED = frame('Turned', { ...at(100, 50, 240), rotation: 30 })

describe('a layer moved to another frame is drawn where it was', () => {
  function move(s: Stage, to: string): SceneNode {
    const before = corners(s, 'Box')
    s.graph.reparentNode(s.id('Box'), to)
    expect(corners(s, 'Box')).toEqual(before)
    return s.layer('Box')
  }

  test('into a turned frame, by turning the other way, and back', () => {
    const s = stage(TURNED, box('Box', at(500, 400, 40, 20)))
    expect(move(s, s.id('Turned')).rotation).toBeCloseTo(-30, 6)

    const { x, y, rotation } = move(s, s.page)
    expect([x, y, rotation].map((value) => Math.round(value * 1e6) / 1e6 + 0)).toEqual([
      500, 400, 0
    ])
  })

  test('into a mirrored frame, by being mirrored itself', () => {
    const s = stage(
      frame('Mirrored', { ...at(100, 100, 300, 200), flipX: true }),
      box('Box', { ...at(150, 120, 40, 20), rotation: 15 })
    )
    const { flipX, flipY } = move(s, s.id('Mirrored'))
    expect(flipX).not.toBe(flipY)
  })

  test('between straight frames, by exactly the distance between them', () => {
    const s = stage(
      frame('Left', at(0, 0, 200), box('Box', { ...at(20, 30, 60, 20), rotation: 45 })),
      frame('Right', at(300, 40, 200))
    )
    expect(move(s, s.id('Right'))).toMatchObject({ x: -280, y: -10, rotation: 45 })
  })
})
