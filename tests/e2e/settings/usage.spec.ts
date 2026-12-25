import type { Page } from '@playwright/test'

import { expect, test } from '#tests/helpers/chat/fixture'

/** Puts use from today and from ten days ago in the count, as the app stores it. */
async function haveUsed(page: Page) {
  await page.evaluate(() => {
    const day = (ago: number) => {
      const date = new Date()
      date.setDate(date.getDate() - ago)
      const two = (part: number) => String(part).padStart(2, '0')
      return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
    }
    const row = { conversation: 'gone', cacheRead: 0, cacheWrite: 0, replies: 1, output: 0 }
    const rows = [
      { ...row, day: day(0), provider: 'acp:codex', model: 'Codex', input: 3000, cost: null },
      { ...row, day: day(10), provider: 'openai', model: 'gpt-x', input: 9000, cost: 0.5 },
      // Priced from the catalog: 2 dollars for a million tokens read.
      {
        ...row,
        day: day(5),
        provider: 'openrouter',
        model: 'test/catalog-model',
        input: 500_000,
        cost: null
      }
    ]
    // oxlint-disable-next-line kalka/no-direct-storage-access -- Seeds the count before the page reads it.
    localStorage.setItem('kalka:usage:v1', JSON.stringify({ since: 1, seeded: true, rows }))
  })
  await page.goto('/settings/usage')
}

test('Usage adds up a period, a model at a time', async ({ configuredChat: chat, page }) => {
  void chat
  await haveUsed(page)
  const panel = page.getByTestId('settings-usage-panel')
  const totals = panel.getByTestId('settings-usage-totals')
  await expect(totals).toContainText('512K', { timeout: 15_000 })
  await expect(totals).toContainText('$1.50')
  const chart = panel.getByTestId('settings-usage-chart')
  await expect(chart.getByRole('listitem')).toHaveCount(30)
  await expect(chart.getByRole('listitem').last()).toHaveAccessibleName(/3K/)
  await expect(panel.getByRole('row', { name: /gpt-x.*2%.*\$0\.50/ })).toBeVisible()
  await expect(panel.getByRole('row', { name: /Deleted conversation/ })).toBeVisible()

  await panel.getByRole('combobox', { name: 'All models' }).click()
  await page.getByRole('option', { name: 'gpt-x' }).click()
  await expect(totals).toContainText('9K')
  await panel.getByRole('combobox', { name: 'All models' }).click()
  await page.getByRole('option', { name: 'All models' }).click()
  await expect(totals).toContainText('512K')

  await panel.getByRole('combobox', { name: 'All models' }).click()
  await page.getByRole('option', { name: 'gpt-x' }).click()
  // Today has only Codex, so the choice of the other model goes with it.
  await panel.getByRole('button', { name: 'Today' }).click()
  await expect(totals).toContainText('3K')
  await expect(totals).toContainText('Not reported')
  await expect(chart).toHaveCount(0)
})

test('Clearing diagnostics clears the usage too', async ({ configuredChat: chat, page }) => {
  void chat
  await haveUsed(page)
  await expect(page.getByTestId('settings-usage-totals')).toContainText('512K', { timeout: 15_000 })
  await page.getByTestId('settings-section-diagnostics').click()
  await page.getByRole('button', { name: 'Clear', exact: true }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Clear', exact: true }).click()
  await page.getByTestId('settings-section-usage').click()
  await expect(page.getByText('Nothing has been used yet.')).toBeVisible()
})
