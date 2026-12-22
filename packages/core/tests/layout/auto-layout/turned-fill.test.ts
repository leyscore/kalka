import { describe, expect, test } from 'bun:test'

import { computeAllLayouts, SceneGraph } from '@kalka/core'

const FILLS = [{ layoutGrow: 1 }, { layoutAlignSelf: 'STRETCH' }] as const

/** A 400 by 300 frame with a 100 by 40 layer set to fill it, turned, and a layer beside it. */
function turnedIn(
  layoutMode: 'HORIZONTAL' | 'VERTICAL',
  fill: (typeof FILLS)[number],
  rotation: number
) {
  const graph = new SceneGraph()
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    layoutMode,
    width: 400,
    height: 300,
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED'
  })
  const layer = graph.createNode('RECTANGLE', frame.id, {
    width: 100,
    height: 40,
    rotation,
    ...fill
  })
  const beside = graph.createNode('RECTANGLE', frame.id, { width: 20, height: 20, layoutGrow: 1 })
  /** Lays the frame out again, as each edit in it does. */
  const layOut = () => {
    graph.updateNode(frame.id, { itemSpacing: frame.itemSpacing + 1 })
    computeAllLayouts(graph)
  }
  return { layer, beside, layOut }
}

describe('a turned layer that fills its auto layout frame', () => {
  test.each(
    (['HORIZONTAL', 'VERTICAL'] as const).flatMap((mode) =>
      FILLS.flatMap((fill) => [30, 90, -90, 120].map((turn) => ({ mode, fill, turn })))
    )
  )('keeps its size at each layout: %o', ({ mode, fill, turn }) => {
    const { layer, layOut } = turnedIn(mode, fill, turn)
    for (let times = 0; times < 3; times++) {
      layOut()
      expect([layer.width, layer.height]).toEqual([100, 40])
    }
  })

  test('leaves the rest of the row to the layers beside it', () => {
    const { layer, beside, layOut } = turnedIn('HORIZONTAL', { layoutGrow: 1 }, 90)
    layOut()
    // Standing, it takes 40 of the 400, and the spacing 1.
    expect(beside.width).toBeCloseTo(359, 1)
    expect([layer.x, layer.y].map(Math.round)).toEqual([-30, 30])
  })

  test.each([0, 180, 1e-7])('still fills when turned by %d degrees', (rotation) => {
    const { layer, layOut } = turnedIn('VERTICAL', { layoutAlignSelf: 'STRETCH' }, rotation)
    layOut()
    expect(layer.width).toBeCloseTo(400, 1)
  })
})
