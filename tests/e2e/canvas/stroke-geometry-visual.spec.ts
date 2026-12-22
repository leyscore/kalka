import { test } from '@playwright/test'

import { box } from '#tests/helpers/editor/layout'
import { solidPaint, strokeWith } from '#tests/helpers/editor/paint'
import { expectPicture, SHAPES_ONLY } from '#tests/helpers/editor/picture'
import { useEditor } from '#tests/helpers/editor/session'
import { outline } from '#tests/helpers/vector-network'

const editor = useEditor('/?test&no-chrome&no-rulers')

test('lines end and corners join as asked, a point too long being cut', async () => {
  const slope = outline([
    [0, 0],
    [120, 40]
  ])
  const ends = (['NONE', 'ROUND', 'SQUARE'] as const).map((cap, index) => ({
    ...box(`Ends ${cap}`, 120, 41, 92 + index * 190, 72),
    type: 'VECTOR' as const,
    vectorNetwork: slope,
    strokeCap: cap,
    strokes: [strokeWith(solidPaint(0.23, 0.51, 0.96), 20, { cap })]
  }))
  // The points of so thin a star are longer than 1 times the stroke, and shorter than 12.
  const corners = [
    ['MITER', 1],
    ['MITER', 12],
    ['BEVEL', 4],
    ['ROUND', 4]
  ] as const
  const stars = corners.map(([join, strokeMiterLimit], index) => ({
    ...box(`Joins ${join} ${strokeMiterLimit}`, 110, 110, 72 + index * 150, 170),
    type: 'STAR' as const,
    pointCount: 5,
    starInnerRadius: 0.18,
    strokeJoin: join,
    strokeMiterLimit,
    strokes: [strokeWith(solidPaint(0.96, 0.35, 0.12), 10, { join })]
  }))

  await editor.arrange([...ends, ...stars])
  await expectPicture(editor, 'stroke-caps-joins-miter-limits', SHAPES_ONLY)
})
