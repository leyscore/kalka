import { expect, test } from '#tests/helpers/editor/settings'

test('Settings has an address that Back, Forward and a typed link follow', async ({
  page,
  settings
}) => {
  const outside = async () => {
    await expect(settings.window).toBeHidden()
    await expect(page).not.toHaveURL(/\/settings/)
  }
  await settings.open()
  await expect(page).toHaveURL(/\/settings\/appearance\?test/)
  await settings.turnTo('Models')
  await expect(page).toHaveURL(/\/settings\/ai\?test/)

  await page.goBack()
  await outside()

  await page.goForward()
  await expect(settings.window).toBeVisible()
  await expect(page.getByTestId('settings-ai-panel')).toBeVisible()

  await settings.leave()
  await outside()

  await page.goto('/settings/media?test')
  await settings.editor.canvas.waitForInit()
  await expect(settings.window).toBeVisible()
  await expect(settings.tab('Images and photos')).toHaveAttribute('data-state', 'active')
})
