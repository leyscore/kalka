import { expect, test } from '@playwright/test'

import { pointAt, stateOf } from '#tests/helpers/editor/gesture'
import { box } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { expectClip } from '#tests/helpers/editor/picture'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/?test&no-chrome&no-rulers')

test.afterEach(async () => {
  for (const key of ['Control', 'Alt']) await editor.page.keyboard.up(key)
})

test('Alt shows how far the layer under the pointer is, until it is let go', async () => {
  const { Selected } = await editor.arrange([
    { ...box('Selected', 100, 80, 120, 140), fills: [solidPaint(0.25, 0.52, 0.96)] },
    { ...box('Target', 120, 90, 300, 290), fills: [solidPaint(0.95, 0.55, 0.2)] }
  ])
  await editor.select(Selected)
  await pointAt(editor, { x: 340, y: 330 })
  const measuring = () => stateOf(editor, 'measurementMode')

  await editor.page.keyboard.down('Alt')
  await expect.poll(measuring).toBe('shallow')
  await expectClip(editor, 'distance-measurement', { x: 80, y: 90, width: 390, height: 340 })

  await editor.page.keyboard.up('Alt')
  await expect.poll(measuring).toBe('off')
})

test('with Control too, it measures to a layer inside a component', async () => {
  const { Selected, Card, Inside } = await editor.arrange([
    box('Selected', 50, 50, 100, 100),
    {
      ...box('Card', 200, 160, 250, 100),
      type: 'COMPONENT',
      fills: [solidPaint(1, 1, 1)],
      holds: [box('Inside', 80, 60, 30, 30)]
    }
  ])
  await editor.select(Selected)
  await pointAt(editor, { x: 300, y: 150 })
  const measuredTo = () => stateOf(editor, 'hoveredNodeId')

  await editor.page.keyboard.down('Alt')
  await expect.poll(measuredTo).toBe(Card)
  await editor.page.keyboard.down('Control')
  await expect.poll(measuredTo).toBe(Inside)
})
