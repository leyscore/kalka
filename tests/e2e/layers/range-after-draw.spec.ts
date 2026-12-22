import { expect, test } from '@playwright/test'

import { LayersPanel } from '#tests/helpers/editor/layers-panel'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor()

test('Shift-click extends the selection from a layer just drawn on the canvas', async () => {
  for (const x of [100, 200, 300]) await editor.draw('r', x, 100, 60, 60)
  const panel = new LayersPanel(editor)
  await expect(panel.chosen).toHaveText(['Rectangle 3'])

  await panel.named('Rectangle 1').click({ modifiers: ['Shift'] })
  await expect(panel.chosen).toHaveText(['Rectangle 3', 'Rectangle 2', 'Rectangle 1'])
  expect(await editor.selection()).toHaveLength(3)
})
