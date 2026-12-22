import { expect, test } from '#tests/helpers/editor/settings'

for (const theme of ['light', 'dark']) {
  test(`Settings on a phone, in the ${theme} theme`, async ({ page, settings }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.evaluate(async (wanted) => {
      const path = '/src/app/shell/theme.ts'
      const { useAppTheme } = await import(path)
      useAppTheme().setTheme(wanted)
    }, theme)

    await settings.open('Models')
    await expect(page.getByTestId('settings-ai-panel')).toBeVisible()
    await expect(settings.window).toHaveScreenshot(`mobile-settings-models-${theme}.png`)

    await settings.turnTo('Shared storage')
    await expect(page.getByTestId('settings-storage-panel')).toBeVisible()
    await expect(settings.window).toHaveScreenshot(`mobile-settings-storage-${theme}.png`)
  })
}
