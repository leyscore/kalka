import { expect, test } from '@playwright/test'

import { openStory } from '#tests/helpers/storybook'

test('a layer is renamed in its row, and stays selected when focus leaves the list', async ({
  page
}) => {
  await openStory(page, 'app-editor-layer-tree--virtualized', 'light')
  const layer = page.getByRole('treeitem').first()
  const name = layer.locator('[data-slot="label"]')
  await layer.focus()
  await name.dblclick()
  const field = layer.getByRole('textbox')
  await expect(field).toBeFocused()
  await field.fill('Renamed layer')
  await field.press('Enter')
  await expect(name).toHaveText('Renamed layer')

  await layer.focus()
  await expect(layer).toHaveAttribute('aria-selected', 'true')
  const outside = page.getByRole('button', { name: 'Outside tree' })
  await outside.click()
  await expect(outside).toBeFocused()
  await expect(layer).toHaveAttribute('aria-selected', 'true')
})
