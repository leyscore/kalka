import { expect, test } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'
import { openAppMenu } from '#tests/helpers/menu'

test('language can be changed from Appearance and persists', async ({ page }) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()

  await page.getByTestId('app-settings-trigger').click()
  await page.getByRole('radio', { name: 'Dark', exact: true }).click()
  await page.getByTestId('settings-language').click()
  await page.getByRole('option', { name: 'Русский' }).click()
  await expect(page.getByTestId('app-settings')).toContainText('Настройки')
  await expect(page.getByRole('radio', { name: 'Тёмная', exact: true })).toBeChecked()
  await expect(page.getByRole('combobox', { name: 'Анимации' })).toHaveText('Как в системе')

  await page.reload()
  await canvas.waitForInit()
  // Settings has an address, so a reload reopens it.
  await expect(page.getByTestId('app-settings')).toBeVisible()
  await expect(page.getByTestId('settings-language')).toContainText('Русский')

  await page.getByTestId('settings-language').click()
  await page.getByRole('option', { name: 'English' }).click()
  await expect(page.getByTestId('app-settings')).toContainText('Settings')
  await expect(page.getByRole('radio', { name: 'Dark', exact: true })).toBeChecked()
  await expect(page.getByRole('combobox', { name: 'Animations' })).toHaveText('Follow system')
})

test('snapping preferences persist and apply to editor sessions', async ({ page }) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()

  await page.getByTestId('app-settings-trigger').click()
  await page.getByTestId('settings-section-editing').click()
  await expect(page.getByTestId('settings-editing-panel')).toBeVisible()
  const geometry = page.getByRole('switch', { name: 'Snap to geometry' })
  const objects = page.getByRole('switch', { name: 'Snap to objects' })
  const pixelGrid = page.getByRole('switch', { name: 'Snap to pixel grid' })
  await expect(geometry).toBeChecked()
  await expect(objects).toBeChecked()
  await expect(pixelGrid).toBeChecked()

  await geometry.click()
  await objects.click()
  await pixelGrid.click()
  await expect
    .poll(() => page.evaluate(() => window.kalka?.getStore?.().state.snappingPreferences ?? null))
    .toEqual({ geometry: false, objects: false, pixelGrid: false })

  await page.getByTestId('app-settings-back').click()
  await page.reload()
  await canvas.waitForInit()
  await page.getByTestId('app-settings-trigger').click()
  await page.getByTestId('settings-section-editing').click()
  await expect(geometry).not.toBeChecked()
  await expect(objects).not.toBeChecked()
  await expect(pixelGrid).not.toBeChecked()
  await expect(
    page.evaluate(() => window.kalka?.getStore?.().state.snappingPreferences ?? null)
  ).resolves.toEqual({ geometry: false, objects: false, pixelGrid: false })

  await geometry.click()
  await objects.click()
  await pixelGrid.click()
})

test('Preferences menu snapping controls use the same preferences', async ({ page }) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()

  await openAppMenu(page, 'View')
  await page.getByRole('menuitem', { name: 'Preferences' }).hover()
  const geometry = page.getByRole('menuitemcheckbox', { name: 'Snap to geometry' })
  const objects = page.getByRole('menuitemcheckbox', { name: 'Snap to objects' })
  const pixelGrid = page.getByRole('menuitemcheckbox', { name: 'Snap to pixel grid' })
  await expect(geometry).toBeChecked()
  await expect(objects).toBeChecked()
  await expect(pixelGrid).toBeChecked()
  await objects.click()

  await page.getByTestId('app-settings-trigger').click()
  await page.getByTestId('settings-section-editing').click()
  await expect(page.getByRole('switch', { name: 'Snap to objects' })).not.toBeChecked()
  await page.getByRole('switch', { name: 'Snap to objects' }).click()
})

test('settings shortcut preserves the last visited section', async ({ page }) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()

  await page.getByTestId('app-settings-trigger').click()
  await page.getByTestId('settings-section-media').click()
  await page.getByTestId('app-settings-back').click()

  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,')
  await expect(page.getByTestId('settings-media-panel')).toBeVisible()
})

test('the sidebar folds, and the arrows go between the pages opened', async ({ page }) => {
  await page.goto('/settings/appearance?test')
  await new CanvasHelper(page).waitForInit()
  const path = page.getByTestId('settings-path')
  const previous = page.getByTestId('settings-previous-page')
  const next = page.getByTestId('settings-next-page')
  // The keyboard starts on the open section rather than on the first button of the bar.
  await expect(page.getByTestId('settings-section-appearance')).toBeFocused()
  await expect(previous).toBeDisabled()

  await page.getByTestId('settings-section-agent').click()
  await page.getByTestId('settings-agent-tools').click()
  await expect(path).toContainText(/Agent\s*\/\s*Tool access/)
  await previous.click()
  await expect(page.getByTestId('settings-agent-panel')).toBeVisible()
  await previous.click()
  await expect(page.getByTestId('settings-appearance-panel')).toBeVisible()
  await expect(previous).toBeDisabled()
  await next.click()
  await expect(page.getByTestId('settings-agent-panel')).toBeVisible()

  const toggle = page.getByTestId('settings-sidebar-toggle')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  // Folded, the sections keep their names.
  await page.getByRole('tab', { name: 'Models', exact: true }).click()
  await expect(page.getByTestId('settings-ai-panel')).toBeVisible()
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
})
