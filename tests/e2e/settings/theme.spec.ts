import { expect, test } from '#tests/helpers/editor/settings'

test('the theme is chosen beside the animations, is kept, and Auto follows the system', async ({
  page,
  settings
}) => {
  const app = page.locator('html')
  const appearance = page.getByTestId('settings-appearance-panel')
  const theme = (name: string) =>
    appearance
      .getByRole('radiogroup', { name: 'Theme', exact: true })
      .getByRole('radio', { name, exact: true })
  await page.emulateMedia({ colorScheme: 'dark' })
  await settings.open()
  await expect(appearance.getByRole('combobox', { name: 'Animations', exact: true })).toBeVisible()

  await theme('Light').click()
  await expect(app).toHaveAttribute('data-theme', 'light')
  await expect(app).toHaveAttribute('data-theme-setting', 'light')

  await settings.reload()
  await expect(app).toHaveAttribute('data-theme', 'light')
  await expect(theme('Light')).toBeChecked()

  await theme('Dark').click()
  await expect(app).toHaveAttribute('data-theme', 'dark')

  await theme('Auto').click()
  await expect(app).toHaveAttribute('data-theme-setting', 'auto')
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await expect(app).toHaveAttribute('data-theme', colorScheme)
  }
})
