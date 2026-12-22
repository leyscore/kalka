import { describe, expect, test } from 'bun:test'

import { paintOf } from '#core-tests/helpers/sketch'
import { box, stage, words, type Drawing } from '#core-tests/helpers/stage'

import { TRANSPARENT } from '@kalka/core/constants'
import type { Color, Fill } from '@kalka/scene-graph'

const paint = (color: Color): Fill => paintOf(color)

describe('combining layers', () => {
  // Recorded in Figma desktop 126 from the canvas.
  test.each([
    ['UNION', 'Union', 'Top'],
    ['SUBTRACT', 'Subtract', 'Base'],
    ['INTERSECT', 'Intersect', 'Top'],
    ['EXCLUDE', 'Exclude', 'Top']
  ] as const)(
    'with %s makes %s, filled like the %s and without its stroke',
    (operation, name, painted) => {
      const strokes = [
        { ...paint({ r: 0, g: 0, b: 0, a: 1 }), weight: 1, align: 'CENTER' as const }
      ]
      const { editor, select, stack, layer, result } = stage([
        box('Base', { fills: [paint({ r: 0, g: 1, b: 0, a: 1 })], strokes }),
        box('Top', { x: 20, fills: [paint({ r: 0, g: 0, b: 1, a: 1 })], strokes })
      ])
      select('Top', 'Base')
      const { fills } = structuredClone(layer(painted))
      const made = editor.booleanOperationSelected(operation)

      expect(stack()).toEqual([[name, ['Base', 'Top']]])
      expect(result()).toMatchObject({ id: made, booleanOperation: operation, fills, strokes: [] })
      editor.undoAction()
      expect(stack()).toEqual(['Base', 'Top'])
      editor.redoAction()
      expect(result()).toMatchObject({ booleanOperation: operation, fills, strokes: [] })
    }
  )

  test.each<[string, Drawing[]]>([
    ['a font that is missing', [words('A', { text: 'No', fontFamily: 'Missing' }), box('B')]],
    ['letters that need shaping', [words('A', { text: 'مرحبا', fontFamily: 'Inter' }), box('B')]],
    [
      'an image',
      [
        box('A', {
          fills: [
            {
              type: 'IMAGE',
              imageHash: 'image',
              imageScaleMode: 'FILL',
              color: TRANSPARENT,
              opacity: 1,
              visible: true
            }
          ]
        }),
        box('B')
      ]
    ],
    ['only one layer', [box('A')]]
  ])('is refused for %s, which leaves everything as it was', (_what, drawings) => {
    const { editor, select, stack, selected } = stage(drawings)
    const names = drawings.map(({ look }) => look.name ?? '')
    select(...names)
    expect(editor.booleanOperationSelected('UNION')).toBeNull()
    expect([stack(), selected()]).toEqual([names, names])
    expect(editor.undo.canUndo).toBe(false)
  })
})
