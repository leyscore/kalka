import type { Locator } from '@playwright/test'

import { boxOf } from '#tests/helpers/editor/session'
import { expect, test } from '#tests/helpers/editor/settings'

test('the pages of Settings are tabs the arrows, Home and End go through', async ({
  page,
  settings
}) => {
  await settings.open()
  const tabs = settings.window.getByRole('tab')
  const openPage = settings.window.getByRole('tabpanel')
  const expectOpen = async (tab: Locator, panel: string) => {
    await expect(tab).toBeFocused()
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByTestId(panel)).toBeVisible()
    // One page shows at a time, and it takes its name from its tab.
    await expect(openPage).toHaveCount(1)
    await expect(openPage).toHaveAccessibleName((await tab.textContent())?.trim() ?? '')
  }

  await expect(settings.tab('Appearance')).toHaveAttribute('aria-selected', 'true')
  await expect(settings.window).toHaveScreenshot('settings-tabs-appearance.png')
  for (const tab of await tabs.all()) await expect(tab).toHaveCSS('cursor', 'pointer')

  await settings.tab('Appearance').focus()
  await settings.editor.press('ArrowDown')
  await expectOpen(settings.tab('Editing'), 'settings-editing-panel')

  await settings.editor.press('Home')
  await expectOpen(settings.tab('Account'), 'settings-account-panel')

  await settings.editor.press('End')
  await expect(tabs.last()).toBeFocused()

  await settings.leave()
})

test('the sections of Settings start at the same height on a tall window', async ({
  page,
  settings
}) => {
  const top = async (height: number) => {
    await page.setViewportSize({ width: 1280, height })
    return (await boxOf(settings.tab('Account'))).y
  }
  // Without the opening animation, which moves everything while it plays.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await settings.open()
  expect(await top(1440)).toBe(await top(800))
})

test('the name in Account keeps its room in a window with little beside the sidebar', async ({
  page,
  settings
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await settings.open()
  await settings.tab('Account').click()
  const field = page.getByTestId('settings-collab-name')
  for (const width of [768, 800, 900, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    expect((await boxOf(field)).width).toBeGreaterThan(200)
  }
})
