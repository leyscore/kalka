import { expect, test } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'

test('settings tabs associate panels and support vertical keyboard navigation', async ({
  page
}) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  await page.getByTestId('app-settings-trigger').click()
  const dialog = page.getByTestId('app-settings')
  const appearance = dialog.getByRole('tab', { name: 'Appearance', exact: true })
  for (const tab of await dialog.getByRole('tab').all()) {
    await expect(tab).toHaveCSS('cursor', 'pointer')
  }
  await expect(appearance).toHaveAttribute('aria-selected', 'true')
  await expect(dialog).toHaveScreenshot('settings-tabs-appearance.png')
  await appearance.focus()
  await appearance.press('ArrowDown')
  const editing = page.getByTestId('settings-section-editing')
  await expect(editing).toBeFocused()
  await expect(editing).toHaveAttribute('aria-selected', 'true')
  await expect(dialog.getByRole('tabpanel')).toHaveCount(1)
  await expect(page.getByTestId('settings-editing-panel')).toBeVisible()
  await expect(dialog.getByRole('tabpanel')).toHaveAttribute(
    'aria-labelledby',
    (await editing.getAttribute('id')) ?? ''
  )
  await editing.press('Home')
  const account = page.getByTestId('settings-section-server')
  await expect(account).toBeFocused()
  await expect(page.getByTestId('settings-account-panel')).toBeVisible()
  await account.press('End')
  await expect(dialog.getByRole('tab').last()).toBeFocused()
  await page.getByTestId('app-settings-back').click()
  await expect(dialog).not.toBeVisible()
})
