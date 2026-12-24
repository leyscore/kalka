import { test } from '@playwright/test'

import { box } from '#tests/helpers/editor/layout'
import { solidPaint, strokeWith } from '#tests/helpers/editor/paint'
import { expectPicture, SHAPES_ONLY } from '#tests/helpers/editor/picture'
import { useEditor } from '#tests/helpers/editor/session'
import {
  outline,
  savedOutline,
  vectorNetwork,
  vectorSegment,
  vectorVertex
} from '#tests/helpers/vector-network'

const editor = useEditor('/?test&no-chrome&no-rulers')

const BLUE = solidPaint(0.23, 0.51, 0.96)

/** The corners of a rectangle, clockwise from its top left. */
function rectangle(x: number, y: number, width: number, height: number) {
  const [right, bottom] = [x + width, y + height]
  return [
    [x, y],
    [right, y],
    [right, bottom],
    [x, bottom]
  ] as [number, number][]
}

test('a line beside a filled square, in the same path, keeps its stroke', async () => {
  const square = outline(rectangle(0, 0, 120, 120), true)
  await editor.arrange([
    {
      ...box('Square and line', 300, 160, 160, 110),
      type: 'VECTOR',
      fills: [BLUE],
      strokes: [strokeWith(solidPaint(0.95, 0.25, 0.15), 8)],
      vectorNetwork: vectorNetwork(
        [...square.vertices, vectorVertex(170, 60), vectorVertex(300, 60)],
        [...square.segments, vectorSegment(4, 5)],
        square.regions
      )
    }
  ])
  await expectPicture(editor, 'mixed-region-open-segment', SHAPES_ONLY)
})

test('shapes inside one another are a hole, then full again', async () => {
  await editor.arrange([
    {
      ...box('Card', 240, 144, 160, 110),
      type: 'VECTOR',
      fills: [BLUE],
      fillGeometry: [
        savedOutline(
          'EVENODD',
          rectangle(0, 0, 240, 144),
          rectangle(28, 28, 184, 88),
          rectangle(48, 48, 144, 12)
        )
      ]
    }
  ])
  await expectPicture(editor, 'even-odd-vector-holes', SHAPES_ONLY)
})
