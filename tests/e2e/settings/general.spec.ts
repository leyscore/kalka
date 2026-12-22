import { expect, test } from '#tests/helpers/editor/settings'
import { openAppMenu } from '#tests/helpers/menu'

const SNAPPING = ['Snap to geometry', 'Snap to objects', 'Snap to pixel grid']

test('the language changes at once, is kept, and leaves the other choices alone', async ({
  page,
  settings
}) => {
  const language = page.getByTestId('settings-language')
  const expectIn = async (words: {
    title: string
    dark: string
    animations: string
    system: string
  }) => {
    await expect(settings.window).toContainText(words.title)
    await expect(page.getByRole('radio', { name: words.dark, exact: true })).toBeChecked()
    await expect(settings.choice(words.animations)).toHaveText(words.system)
  }
  await settings.open('Appearance')
  await page.getByRole('radio', { name: 'Dark', exact: true }).click()

  await settings.pick(language, 'Русский')
  await expectIn({
    title: 'Настройки',
    dark: 'Тёмная',
    animations: 'Анимации',
    system: 'Как в системе'
  })
  await settings.reload()
  await expect(language).toContainText('Русский')

  await settings.pick(language, 'English')
  await expectIn({
    title: 'Settings',
    dark: 'Dark',
    animations: 'Animations',
    system: 'Follow system'
  })
})

test('snapping is turned off in Settings, for the open document and the next ones', async ({
  page,
  settings
}) => {
  const inDocument = () =>
    page.evaluate(() => window.kalka?.getStore?.()?.state.snappingPreferences)
  const allOff = { geometry: false, objects: false, pixelGrid: false }
  await settings.open('Editing')
  for (const name of SNAPPING) {
    await expect(settings.toggle(name)).toBeChecked()
    await settings.toggle(name).click()
  }
  await expect.poll(inDocument).toEqual(allOff)

  await settings.comeBack('Editing')
  for (const name of SNAPPING) await expect(settings.toggle(name)).not.toBeChecked()
  expect(await inDocument()).toEqual(allOff)
})

test('the Preferences menu and Settings show the same snapping', async ({ page, settings }) => {
  await openAppMenu(page, 'View')
  await page.getByRole('menuitem', { name: 'Preferences' }).hover()
  for (const name of SNAPPING) {
    await expect(page.getByRole('menuitemcheckbox', { name })).toBeChecked()
  }
  await page.getByRole('menuitemcheckbox', { name: 'Snap to objects' }).click()

  await settings.open('Editing')
  await expect(settings.toggle('Snap to objects')).not.toBeChecked()
  await expect(settings.toggle('Snap to geometry')).toBeChecked()
})

test('Settings opens again on the page it was left on', async ({ page, settings }) => {
  await page.getByTestId('app-settings-trigger').click()
  await settings.turnTo('Images and photos')
  await settings.leave()

  await settings.open()
  await expect(page.getByTestId('settings-media-panel')).toBeVisible()
})

test('the sidebar folds, and its arrows go through the pages seen', async ({ page, settings }) => {
  const previous = page.getByTestId('settings-previous-page')
  const next = page.getByTestId('settings-next-page')
  const fold = page.getByTestId('settings-sidebar-toggle')
  await page.goto('/settings/appearance?test')
  await settings.editor.canvas.waitForInit()
  // The keyboard starts on the open page's tab rather than on the first button of the bar.
  await expect(settings.tab('Appearance')).toBeFocused()
  await expect(previous).toBeDisabled()

  await settings.turnTo('Agent')
  await page.getByTestId('settings-agent-tools').click()
  await expect(page.getByTestId('settings-path')).toContainText(/Agent\s*\/\s*Tool access/)
  for (const [arrow, panel] of [
    [previous, 'agent'],
    [previous, 'appearance'],
    [next, 'agent']
  ] as const) {
    await arrow.click()
    await expect(page.getByTestId(`settings-${panel}-panel`)).toBeVisible()
    if (panel === 'appearance') await expect(previous).toBeDisabled()
  }

  await fold.click()
  await expect(fold).toHaveAttribute('aria-expanded', 'false')
  // Folded to its icons, the tabs keep their names.
  await settings.turnTo('Models')
  await expect(page.getByTestId('settings-ai-panel')).toBeVisible()
  await fold.click()
  await expect(fold).toHaveAttribute('aria-expanded', 'true')
})
