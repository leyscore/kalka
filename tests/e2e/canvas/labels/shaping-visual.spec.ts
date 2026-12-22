import { test } from '@playwright/test'

import { box } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { expectPicture } from '#tests/helpers/editor/picture'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/?test&no-chrome&no-rulers')

test('names over the layers are kerned, cut to their width and as big at any zoom', async () => {
  // `AVATAR To` is where letters set without kerning would show.
  const ids = await editor.arrange([
    {
      ...box('AVATAR To', 280, 110, 110, 130),
      type: 'FRAME',
      fills: [solidPaint(0.95, 0.97, 1)]
    },
    {
      ...box('Rotated Typography', 250, 100, 470, 140),
      type: 'FRAME',
      rotation: 16,
      fills: [solidPaint(0.93, 0.95, 0.99)]
    },
    {
      ...box('A very long section title that must ellipsize correctly', 300, 170, 100, 330),
      type: 'SECTION',
      fills: [solidPaint(0.96, 0.78, 0.2)]
    },
    {
      ...box('Button collection', 280, 140, 470, 350),
      type: 'COMPONENT_SET',
      fills: [],
      strokes: [],
      holds: [
        {
          ...box('Primary AVATAR To', 190, 48, 24, 54),
          type: 'COMPONENT',
          cornerRadius: 10,
          fills: [solidPaint(0.38, 0.2, 0.92)]
        }
      ]
    }
  ])
  await editor.select(ids['Rotated Typography'])
  await editor.lookAt({ zoom: 1.25, panX: 40, panY: 20 })
  await editor.canvas.waitForRender()
  await expectPicture(editor, 'shaped-labels-zoom-125')

  await editor.select()
  await editor.lookAt({ zoom: 2, panX: -90, panY: -180 })
  await editor.canvas.waitForRender()
  await expectPicture(editor, 'shaped-labels-zoom-200')
})
