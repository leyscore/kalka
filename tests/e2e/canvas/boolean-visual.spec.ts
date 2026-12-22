import { test } from '@playwright/test'

import { box } from '#tests/helpers/editor/layout'
import { solidPaint, strokeWith } from '#tests/helpers/editor/paint'
import { expectPicture, SHAPES_ONLY } from '#tests/helpers/editor/picture'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/?test&no-chrome&no-rulers')

const WAYS = [
  ['UNION', solidPaint(0.23, 0.51, 0.96)],
  ['SUBTRACT', solidPaint(0.96, 0.35, 0.35)],
  ['INTERSECT', solidPaint(0.08, 0.73, 0.73)],
  ['EXCLUDE', solidPaint(0.58, 0.27, 0.95)]
] as const

test('a card and a disc join in each of the four ways', async () => {
  const shade = { r: 0.08, g: 0.1, b: 0.18, a: 0.32 }
  await editor.arrange(
    WAYS.map(([booleanOperation, paint], index) => ({
      ...box(booleanOperation, 124, 104, 72 + index * 152, 92),
      type: 'BOOLEAN_OPERATION',
      booleanOperation,
      fills: [paint],
      strokes: [strokeWith({ ...paint, color: shade }, 2)],
      holds: [
        { ...box('Card', 82, 70, 0, 18), cornerRadius: 14 },
        { ...box('Disc', 82, 104, 42, 0), type: 'ELLIPSE' }
      ]
    }))
  )
  await expectPicture(editor, 'boolean-operations', SHAPES_ONLY)
})
