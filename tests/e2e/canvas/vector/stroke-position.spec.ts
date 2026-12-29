import { test } from '@playwright/test'

import type { Stroke } from '@kalka/scene-graph'

import { box } from '#tests/helpers/editor/layout'
import { solidPaint, strokeWith } from '#tests/helpers/editor/paint'
import { expectPicture, SHAPES_ONLY } from '#tests/helpers/editor/picture'
import { useEditor } from '#tests/helpers/editor/session'
import { outline, savedOutline } from '#tests/helpers/vector-network'

const editor = useEditor('/?test&no-chrome&no-rulers')

const SIDES: Stroke['align'][] = ['INSIDE', 'CENTER', 'OUTSIDE']

const kite = outline(
  [
    [60, 0],
    [120, 60],
    [60, 120],
    [0, 60]
  ],
  true
)

/** A square with a square hole, both drawn clockwise: only the even-odd rule leaves it empty. */
const square = (from: number, to: number) =>
  [
    [from, from],
    [to, from],
    [to, to],
    [from, to]
  ] as [number, number][]
const pierced = savedOutline('EVENODD', square(0, 120), square(35, 85))

const zigzag = outline([
  [0, 90],
  [40, 10],
  [80, 90],
  [120, 10]
])

test('a stroke is inside, on or outside the edge of a closed path, and on an open one', async () => {
  const fills = [solidPaint(0.72, 0.84, 1)]
  const rows = [
    { name: 'Kite', vectorNetwork: kite, fills },
    { name: 'Pierced', fillGeometry: [pierced], fills },
    { name: 'Zigzag', vectorNetwork: zigzag, fills: [] }
  ]
  const holds = rows.flatMap(({ name, ...shape }, row) =>
    SIDES.map((align, column) => ({
      ...box(`${name} ${align}`, 120, 120, 50 + column * 210, 40 + row * 190),
      ...shape,
      type: 'VECTOR' as const,
      strokes: [strokeWith(solidPaint(0.85, 0.2, 0.15), 14, { align, opacity: 0.6 })]
    }))
  )
  // In the corner, where the name of the frame is out of sight.
  const white = [solidPaint(1, 1, 1)]
  await editor.arrange([{ ...box('Board', 700, 620), type: 'FRAME', fills: white, holds }])
  await expectPicture(editor, 'vector-stroke-position', SHAPES_ONLY)
})
