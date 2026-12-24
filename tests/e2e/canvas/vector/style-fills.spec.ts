import { test } from '@playwright/test'

import { box } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { expectPicture, SHAPES_ONLY } from '#tests/helpers/editor/picture'
import { useEditor } from '#tests/helpers/editor/session'
import { savedOutline } from '#tests/helpers/vector-network'

const editor = useEditor('/?test&no-chrome&no-rulers')

/** An upright band of the vector, as tall as it is. */
const band = (left: number, right: number) =>
  savedOutline('NONZERO', [
    [left, 0],
    [right, 0],
    [right, 140],
    [left, 140]
  ])

test('a shape of a vector with its own color keeps it, in a pattern too', async () => {
  const { Flag } = await editor.arrange([
    {
      ...box('Flag', 440, 140, 180, 110),
      type: 'VECTOR',
      fills: [solidPaint(0.3, 0.06, 0.52)],
      fillGeometry: [band(0, 260), { ...band(260, 440), fills: [solidPaint(1, 0.32, 0)] }]
    }
  ])
  await editor.arrange([
    {
      ...box('Papered with flags', 440, 140, 180, 330),
      fills: [
        {
          ...solidPaint(1, 1, 1),
          type: 'PATTERN',
          sourceNodeId: Flag,
          patternTileType: 'RECTANGULAR',
          scale: 0.5
        }
      ]
    }
  ])
  await expectPicture(editor, 'vector-path-style-fills', SHAPES_ONLY)
})
