import { test } from '@playwright/test'

import { box } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { expectPicture, SHAPES_ONLY } from '#tests/helpers/editor/picture'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/?test&no-chrome&no-rulers')

test('corners go from round to smooth, together or each with its own radius', async () => {
  await editor.arrange([
    ...[0, 0.5, 1].map((cornerSmoothing, index) => ({
      ...box(`Smooth at ${cornerSmoothing * 100} %`, 140, 120, 70 + index * 180, 90),
      cornerRadius: 42,
      cornerSmoothing,
      fills: [solidPaint(0.23, 0.51, 0.96)]
    })),
    {
      ...box('Four radii', 160, 120, 610, 90),
      independentCorners: true,
      cornerSmoothing: 1,
      topLeftRadius: 50,
      topRightRadius: 20,
      bottomRightRadius: 50,
      bottomLeftRadius: 8,
      fills: [solidPaint(0.96, 0.35, 0.12)]
    }
  ])
  await expectPicture(editor, 'corner-smoothing-profiles', SHAPES_ONLY)
})
