import { expect, setDefaultTimeout, test } from 'bun:test'

import { add, box, color } from '#core-tests/helpers/sketch'

import { SceneGraph, type Stroke } from '@kalka/scene-graph'

import { named, reopen } from '../reopen'

setDefaultTimeout(60_000)

// Strokes are painted with anything that fills are.
const strokes: Record<string, Stroke> = {
  colour: {
    type: 'SOLID',
    color: color(0.2, 0.4, 0.6),
    opacity: 0.5,
    visible: true,
    weight: 2,
    align: 'INSIDE'
  },
  gradient: {
    type: 'GRADIENT_LINEAR',
    color: color(0, 0, 0),
    gradientStops: [
      { position: 0, color: color(1, 0, 0) },
      { position: 1, color: color(0, 0, 1) }
    ],
    gradientTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
    opacity: 1,
    visible: true,
    weight: 4,
    align: 'OUTSIDE'
  },
  image: {
    type: 'IMAGE',
    color: color(0, 0, 0),
    imageHash: 'abc123',
    imageScaleMode: 'FIT',
    opacity: 1,
    visible: true,
    weight: 3,
    align: 'CENTER'
  }
}

test.each(Object.entries(strokes))(
  'a stroke painted with a %s is saved whole',
  async (_, stroke) => {
    const graph = new SceneGraph()
    add(graph, 'RECTANGLE', 'Outlined', { ...box(0, 0, 100, 100), strokes: [stroke] })
    const [saved] = named(await reopen(graph), 'Outlined').strokes

    // Files have colours in single precision, and only for a stroke that is one colour.
    const { color: paint, ...rest } = stroke
    expect(saved).toMatchObject(rest)
    if (stroke.type !== 'SOLID') return
    for (const channel of ['r', 'g', 'b'] as const)
      expect(saved.color[channel]).toBeCloseTo(paint[channel], 5)
  }
)
