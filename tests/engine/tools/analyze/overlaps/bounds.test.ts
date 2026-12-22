import { describe, expect, test } from 'bun:test'

import type { SceneNode } from '@kalka/scene-graph'

import { OverlapScene } from './helpers'

const SIBLINGS = { category: 'sibling-overlap' } as const

describe('the area a layer covers', () => {
  test('is not taken for an overlay when the larger layer is behind', () => {
    const scene = new OverlapScene()
    scene.rect('Backdrop', [0, 0, 100, 100])
    scene.rect('Badge', [10, 10, 10, 10])
    expect(scene.found()).toEqual(['sibling-overlap: Backdrop, Badge'])
  })

  test('takes in the line under a text', () => {
    const scene = new OverlapScene()
    scene.add('TEXT', 'Link', [0, 0, 100, 10], { textDecoration: 'UNDERLINE' })
    scene.rect('Below', [0, 11, 100, 10])
    expect(scene.found()).toEqual([expect.stringContaining('Below, Link')])
  })

  test('takes in a drawing that is larger than its box', () => {
    const scene = new OverlapScene()
    scene.add('VECTOR', 'Drawing', [0, 0, 10, 10], {
      fillGeometry: [{ commandsBlob: squarePath(200), windingRule: 'NONZERO' }]
    })
    scene.rect('Far', [150, 150, 50, 50])
    expect(scene.found()).toEqual([expect.stringContaining('Drawing, Far')])
  })

  test('takes in an outside stroke along the axes of a rotated layer', () => {
    // Turned 45° around (50, 50), the square reaches x = 42.9 without a stroke. With 20 of stroke
    // it is a square of 50, which reaches 14.6; growing the turned bounds by 20 would give 22.9.
    const beside = (strokes: SceneNode['strokes']) => {
      const scene = new OverlapScene()
      scene.rect('Diamond', [45, 45, 10, 10], { rotation: 45, strokes })
      scene.rect('Dot', [18, 48, 2, 2])
      return scene.found(SIBLINGS)
    }
    const color = { r: 0, g: 0, b: 0, a: 1 }
    const outside = { weight: 20, align: 'OUTSIDE', opacity: 1, visible: true } as const
    expect(beside([{ type: 'SOLID', color, ...outside }])).toEqual([
      'sibling-overlap: Diamond, Dot'
    ])
    expect(beside([])).toEqual([])
  })
})

describe('a layer in a frame', () => {
  /** A frame of 100 at the origin with one child, beside a layer of the page. */
  function framed(frame: Partial<SceneNode>, child: Box, neighbor: Box) {
    const scene = new OverlapScene()
    const inside = scene.add('FRAME', 'Frame', [0, 0, 100, 100], frame)
    scene.rect('Child', child, { inside })
    scene.rect('Neighbor', neighbor)
    return scene.found(SIBLINGS)
  }

  test('covers nothing past the edge of a frame that clips', () => {
    const [child, neighbor]: Box[] = [
      [90, 0, 20, 20],
      [100, 0, 20, 20]
    ]
    expect(framed({ clipsContent: true }, child, neighbor)).toEqual([])
    expect(framed({ clipsContent: false }, child, neighbor)).toEqual([
      'sibling-overlap: Child, Neighbor'
    ])
  })

  // A square turned by 90° around its center covers itself, while its origin moves to (100, 0).
  // A child at (10, 10, 20, 20) then covers (70, 10) to (90, 30).
  test('is found where a turned frame puts it', () => {
    expect(framed({ rotation: 90 }, [10, 10, 20, 20], [72, 12, 10, 10])).toEqual([
      'sibling-overlap: Child, Neighbor',
      'sibling-overlap: Frame, Neighbor'
    ])
  })

  test.each<[string, Box, Box]>([
    ['small', [10, 10, 20, 20], [100, 10, 20, 20]],
    ['nearly as large as the frame', [10, 10, 80, 80], [110, 10, 20, 20]]
  ])('is clipped to where a turned frame is, when it is %s', (_, child, neighbor) => {
    expect(framed({ rotation: 90, clipsContent: true }, child, neighbor)).toEqual([])
  })
})

type Box = [x: number, y: number, width: number, height: number]

/** The path of a square from the origin, in the bytes that a geometry holds: move, 3 lines, close. */
function squarePath(size: number): Uint8Array {
  const corners = [
    [0, 0],
    [size, 0],
    [size, size],
    [0, size]
  ]
  const path = new DataView(new ArrayBuffer(corners.length * 9 + 1))
  corners.forEach(([x, y], index) => {
    path.setUint8(index * 9, index === 0 ? 1 : 2)
    path.setFloat32(index * 9 + 1, x, true)
    path.setFloat32(index * 9 + 5, y, true)
  })
  return new Uint8Array(path.buffer)
}
