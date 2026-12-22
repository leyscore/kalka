import { describe, expect, test } from 'bun:test'

import type { Fill, Stroke } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'
import { applyStrokePaint } from '@kalka/vue'

const RED: Color = { r: 1, g: 0, b: 0, a: 1 }
const BLUE: Color = { r: 0, g: 0, b: 1, a: 1 }

const plain: Fill = { type: 'SOLID', color: RED, opacity: 0.5, visible: true }
const sunset: Fill = {
  ...plain,
  type: 'GRADIENT_LINEAR',
  gradientStops: [
    { color: RED, position: 0 },
    { color: BLUE, position: 1 }
  ],
  gradientTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
}

/** What makes the line itself, whatever it is painted with. */
const line = {
  weight: 6,
  align: 'OUTSIDE',
  cap: 'ROUND',
  join: 'BEVEL',
  dashPattern: [4, 2]
} satisfies Partial<Stroke>

describe('painting a stroke anew', () => {
  test('gives it the whole paint and leaves its line as it was', () => {
    expect(applyStrokePaint({ ...plain, ...line }, sunset)).toEqual({ ...sunset, ...line })
  })

  test('keeps nothing of a gradient it had', () => {
    expect(applyStrokePaint({ ...sunset, ...line }, plain)).toEqual({ ...plain, ...line })
  })

  test('adds no cap, join or dashes to a stroke without them', () => {
    const painted = applyStrokePaint({ ...plain, weight: 1, align: 'INSIDE' }, sunset)
    expect(Object.keys(painted).toSorted()).toEqual(
      [...Object.keys(sunset), 'weight', 'align'].toSorted()
    )
  })

  test('gives it dashes of its own, apart from those of the stroke before', () => {
    const before: Stroke = { ...plain, ...line, dashPattern: [4, 2] }
    applyStrokePaint(before, sunset).dashPattern?.push(99)
    expect(before.dashPattern).toEqual([4, 2])
  })
})
