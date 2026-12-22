import { expect, test } from '@playwright/test'

import { box } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/?test&no-chrome&no-rulers')

test('the name over a variant is drawn in its set, and picks that variant', async () => {
  const { Primary } = await editor.arrange([
    {
      ...box('Button', 220, 120, 100, 100),
      type: 'COMPONENT_SET',
      fills: [],
      strokes: [],
      holds: [
        {
          ...box('Primary', 120, 40, 20, 40),
          type: 'COMPONENT',
          cornerRadius: 8,
          fills: [solidPaint(0.25, 0.49, 0.95)]
        }
      ]
    }
  ])
  await editor.lookAt({ zoom: 2, panX: 80, panY: 80 })

  // The name takes the 24 px of the screen over the variant, whatever the zoom.
  const { x, y } = await editor.spot(120, 140)
  await expect(editor.page).toHaveScreenshot('component-set-member-label.png', {
    clip: { x, y: y - 24, width: 240, height: 24 },
    maxDiffPixels: 0,
    threshold: 0
  })
  await editor.page.mouse.click(x + 24, y - 12)
  await expect.poll(() => editor.selection()).toEqual([Primary])
})
