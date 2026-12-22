import { test } from '@playwright/test'

import { placeInstance } from '#tests/helpers/editor/components'
import { lightUp } from '#tests/helpers/editor/gesture'
import { box } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { expectPicture, TO_THE_PIXEL } from '#tests/helpers/editor/picture'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/?test&no-chrome&no-rulers')

test('what is inside a component or an instance is outlined in purple, as in Figma', async () => {
  const { Card, Badge } = await editor.arrange([
    {
      ...box('Card', 160, 100, 120, 120),
      type: 'COMPONENT',
      fills: [solidPaint(1, 1, 1)],
      holds: [{ ...box('Badge', 60, 40, 20, 20), fills: [solidPaint(0.6, 0.6, 0.6)] }]
    }
  ])
  const instance = await placeInstance(editor, Card, { x: 340, y: 120 })
  const [copy] = (await editor.layer(instance)).childIds

  await editor.select(Badge)
  await lightUp(editor, copy)
  await expectPicture(editor, 'component-descendant-outlines', TO_THE_PIXEL, [600, 320])
})
