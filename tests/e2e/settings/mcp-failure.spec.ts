import type { Page } from '@playwright/test'

import { expect, test, type SettingsDesk } from '#tests/helpers/editor/settings'

/** The app asks whether the server is well with and without its tools (`/health?tools=0`). */
const HEALTH = /\/health(\?.*)?$/

test.beforeEach(async ({ page, settings }) => {
  await page.route(HEALTH, (route) => route.abort())
  await settings.reload()
  await settings.open()
})

test('a server that does not answer is explained in the language of the app', async ({
  page,
  settings
}) => {
  const explained = (title: string) => page.getByRole('alert', { name: title })
  await settings.turnTo('MCP')
  await expect(explained('MCP server did not respond in time')).toContainText(
    'It did not become ready within the startup timeout.'
  )
  // Not in the words the failure carried.
  await expect(
    page.getByTestId('settings-mcp-automation-panel').getByRole('alert')
  ).not.toContainText('did not become healthy')

  await settings.turnTo('Appearance')
  await settings.pick(page.getByTestId('settings-language'), 'Русский')
  await settings.turnTo('MCP')
  await expect(explained('MCP-сервер не ответил вовремя')).toContainText(
    'Он не стал готовым за отведённое время.'
  )
})

test('the technical details of a failure are folded, and can be copied', async ({
  page,
  settings
}) => {
  const details = settings.button('Details')
  const text = page.getByTestId('settings-mcp-failure-detail')
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await settings.turnTo('MCP')
  await expect(page.getByTestId('settings-mcp-failure')).toBeVisible()
  // Folded, they are not in the page at all, so the alert does not read them out.
  await expect(details).toHaveAttribute('aria-expanded', 'false')
  await expect(text).toHaveCount(0)

  await details.click()
  await expect(details).toHaveAttribute('aria-expanded', 'true')
  await expect(text).toBeVisible()
  expect(await copyDetails(page, settings)).toMatch(/code=(unreachable|timeout)/)
})

async function copyDetails(page: Page, settings: SettingsDesk): Promise<string> {
  await settings.button('Copy details').click()
  await expect(page.getByText('Diagnostic details copied.', { exact: true })).toBeVisible()
  return page.evaluate(() => navigator.clipboard.readText())
}
