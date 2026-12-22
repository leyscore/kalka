import { expect, test, type Page } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'

async function openChatSettings(page: Page) {
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,')
  await page.getByTestId('settings-section-agent').click()
}

async function reloadAndOpenChatSettings(page: Page) {
  await page.reload()
  await new CanvasHelper(page).waitForInit()
  await openChatSettings(page)
}

test('chat step limit validates, persists and preserves reasoning preferences', async ({
  page
}) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  await openChatSettings(page)
  // The control must sit in a row that names it; an accessible name alone left
  // it unlabeled in the panel.
  const row = page
    .locator('[data-slot="settings-row"]')
    .filter({ hasText: 'Steps allowed per message' })
  await expect(row).toContainText('How far built-in AI may go on one message')
  const limit = row.getByRole('combobox', { name: 'Steps allowed per message' })
  await expect(limit).toHaveText('50')
  // The numeric field only appears behind the custom option.
  await expect(row.getByRole('spinbutton')).toHaveCount(0)
  await limit.click()
  // Typing picks the option even where the open list reaches past the window's edge.
  await page.keyboard.type('Custom')
  await page.keyboard.press('Enter')

  const custom = row.getByRole('spinbutton', { name: /Steps allowed per message/ })
  for (const invalid of ['', '0', '1.5', '1001']) {
    await custom.fill(invalid)
    await custom.press('Enter')
    await expect(custom).toHaveAttribute('aria-invalid', 'true')
    await expect(custom).toHaveAccessibleDescription(/Pick a whole number between 1 and 1000/)
  }

  await custom.fill('137')
  await custom.press('Enter')
  await expect(custom).toHaveAttribute('aria-invalid', 'false')

  const reasoning = page.getByRole('combobox', { name: 'Reasoning display' })
  await reasoning.click()
  await page.getByRole('option', { name: 'Expanded by default', exact: true }).click()

  await reloadAndOpenChatSettings(page)
  // A value outside the presets keeps the custom option selected.
  await expect(limit).toHaveText('Custom…')
  await expect(row.getByRole('spinbutton', { name: /Steps allowed per message/ })).toHaveValue(
    '137'
  )
  await expect(reasoning).toHaveText('Expanded by default')

  // A preset commits without revealing the field, and an invalid draft is not saved.
  await limit.click()
  // The open list can reach past the window's edge, so the preset is typed, as Custom was.
  await page.keyboard.type('200')
  await page.keyboard.press('Enter')
  await expect(limit).toHaveText('200')
  await reloadAndOpenChatSettings(page)
  await expect(limit).toHaveText('200')
})

test('the number of agents at once and their model are kept', async ({ page }) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  await openChatSettings(page)
  const team = page.getByTestId('settings-agent-team')
  const count = team.getByRole('combobox', { name: 'Agents at the same time' })
  const model = team.getByRole('combobox', { name: 'Added agents' })
  await expect(count).toHaveText('3')
  await expect(model).toHaveText('Same as Design')

  await count.click()
  await page.getByRole('option', { name: '5', exact: true }).click()
  await reloadAndOpenChatSettings(page)
  await expect(count).toHaveText('5')
})
