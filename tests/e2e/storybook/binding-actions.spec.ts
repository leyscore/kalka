import { expect, test } from '@playwright/test'

import { openStory } from '#tests/helpers/storybook'

test('a value becomes a variable of its own, then lets go of it', async ({ page }) => {
  await openStory(page, 'app-editor-properties-binding-field--picker-actions')
  const value = page.getByLabel('Unbound field', { exact: true })
  const openPicker = () => value.getByRole('button', { name: 'Apply variable' }).click()

  await openPicker()
  await page.getByRole('button', { name: /number variable/ }).click()
  const name = page.getByPlaceholder('Variable name')
  const create = page.getByRole('button', { name: 'Create', exact: true })
  await expect(name).toBeFocused()
  await expect(create).toBeDisabled()
  await name.fill('New spacing')
  await create.click()
  await expect(value).toHaveAttribute('data-bound')

  await openPicker()
  await page.getByRole('button', { name: 'Detach variable' }).click()
  await expect(value).toHaveAttribute('data-unbound')
})
