import { test } from '@playwright/test'

import type { Stroke } from '@kalka/scene-graph'

import { box } from '#tests/helpers/editor/layout'
import { gradientPaint, solidPaint, strokeWith } from '#tests/helpers/editor/paint'
import { expectPicture, SHAPES_ONLY } from '#tests/helpers/editor/picture'
import { useEditor, type LayerPlan } from '#tests/helpers/editor/session'
import { outline } from '#tests/helpers/vector-network'

const editor = useEditor('/?test&no-chrome&no-rulers')

type Gradient = Parameters<typeof gradientPaint>[0]

const orangeToBlue = (kind: Gradient) => gradientPaint(kind, [0.96, 0.35, 0.12], [0.23, 0.51, 0.96])
const GREEN = solidPaint(0.13, 0.72, 0.33)

function ring(name: string, x: number, y: number, stroke: Stroke): LayerPlan {
  return { ...box(name, 130, 130, x, y), fills: [], strokes: [stroke] }
}

test('strokes take gradients, on boxes, paths, dashes, arrow heads and lines', async () => {
  const sideways = orangeToBlue('GRADIENT_LINEAR')
  const alongPath = (details?: Partial<Stroke>) => strokeWith(sideways, 18, details)
  const path = (name: string, y: number, stroke: Stroke): LayerPlan => ({
    ...box(name, 260, 1, 300, y),
    type: 'VECTOR',
    fills: [],
    strokes: [stroke],
    vectorNetwork: outline([
      [0, 0],
      [260, 0]
    ])
  })

  await editor.arrange([
    // Thick rings: near the edge alone, a radial and a diamond gradient look the same.
    ...(
      ['GRADIENT_LINEAR', 'GRADIENT_RADIAL', 'GRADIENT_ANGULAR', 'GRADIENT_DIAMOND'] as const
    ).map((kind, index) => ring(kind, 70 + index * 200, 80, strokeWith(orangeToBlue(kind), 44))),
    // One plain color after them, which must not keep their gradient.
    ring('Plain', 70, 260, strokeWith(GREEN, 16)),
    // Each of these three is drawn its own way: an outline, a stroked path, shapes for the heads.
    path('Whole', 260, alongPath()),
    path('Dashed', 330, alongPath({ dashPattern: [24, 12] })),
    {
      ...path('Arrow', 400, alongPath({ cap: 'ARROW_EQUILATERAL' })),
      strokeCap: 'ARROW_EQUILATERAL'
    },
    // A line has no height, so all it draws is out of its box.
    {
      ...box('Green arrow', 200, 0, 640, 300),
      type: 'LINE',
      strokeCap: 'ARROW_LINES',
      strokes: [strokeWith(GREEN, 8)]
    },
    { ...box('Line', 200, 0, 640, 370), type: 'LINE', strokes: [strokeWith(sideways, 12)] }
  ])
  await expectPicture(editor, 'gradient-strokes', SHAPES_ONLY)
})
