import { expect, test } from '@playwright/test'

import { DesignPanel } from '#tests/helpers/editor/design-panel'
import { place } from '#tests/helpers/editor/layout'
import { useEditor } from '#tests/helpers/editor/session'

/** How the side panels look for each kind of selection. */
const editor = useEditor('/')
const panel = new DesignPanel(editor)

test('nothing selected', async () => {
  await expect(panel.about('empty')).toHaveScreenshot('empty-canvas.png')
})

test('a rectangle with round corners', async () => {
  const { Card } = await editor.arrange([
    { type: 'RECTANGLE', name: 'Card', ...place(100, 100, 180, 120), cornerRadius: 16 }
  ])
  await editor.select(Card)
  await expect(panel.about('single')).toHaveScreenshot('single-rectangle.png')
})

test('a text', async () => {
  const text = { text: 'Panel typography', fontSize: 24 }
  const { Heading } = await editor.arrange([
    { type: 'TEXT', name: 'Heading', ...place(100, 100, 240, 80), ...text }
  ])
  await editor.select(Heading)
  await expect(panel.about('single')).toHaveScreenshot('text-selection.png')
})

test('layers of two kinds', async () => {
  const { Rectangle, Ellipse } = await editor.arrange([
    { type: 'RECTANGLE', name: 'Rectangle', ...place(100, 100, 120, 80) },
    { type: 'ELLIPSE', name: 'Ellipse', ...place(260, 100, 100, 100) }
  ])
  await editor.select(Rectangle, Ellipse)
  await expect(panel.about('multi')).toHaveScreenshot('mixed-selection.png')
})

test('an instance, with a text and a switch to set', async () => {
  const label = { id: '40:1', name: 'Label', type: 'TEXT', defaultValue: 'Button' } as const
  const enabled = { id: '40:2', name: 'Enabled', type: 'BOOLEAN', defaultValue: 'true' } as const
  const { Button } = await editor.arrange([
    {
      type: 'COMPONENT',
      name: 'Button',
      componentPropertyDefinitions: [label, enabled],
      holds: [
        {
          type: 'TEXT',
          name: 'Label',
          text: 'Button',
          componentPropertyReferences: [{ propertyId: label.id, field: 'TEXT' }]
        },
        {
          type: 'FRAME',
          name: 'State',
          componentPropertyReferences: [{ propertyId: enabled.id, field: 'VISIBLE' }]
        }
      ]
    }
  ])
  await editor.page.evaluate((component) => {
    const store = window.kalka?.getStore?.()
    const instance = store?.graph.createInstance(component, store.state.currentPageId)
    if (instance) store?.select([instance.id])
  }, Button)
  await expect.poll(async () => (await editor.selected()).type).toBe('INSTANCE')
  await editor.canvas.waitForRender()
  await expect(panel.about('single')).toHaveScreenshot('instance.png')
})

test('a group in a group, in the layer list', async () => {
  const ids = await editor.arrange([
    {
      type: 'GROUP',
      name: 'Outer group',
      expanded: true,
      holds: [
        {
          type: 'GROUP',
          name: 'Inner group',
          expanded: true,
          holds: [{ type: 'RECTANGLE', name: 'Nested rectangle' }]
        }
      ]
    }
  ])
  await editor.select(ids['Inner group'])
  await editor.page
    .getByTestId('layers-item')
    .filter({ hasText: 'Inner group' })
    .locator('[data-slot="disclosure"]')
    .click()
  await expect(editor.page.getByTestId('layers-panel')).toHaveScreenshot(
    'nested-groups-layer-tree.png'
  )
})
