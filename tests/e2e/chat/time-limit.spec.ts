import { test, expect } from '#tests/helpers/chat/fixture'

test('the time limit chosen in the agent’s settings stays chosen after a reload', async ({
  configuredChat: chat,
  page
}) => {
  void chat
  await page.getByTestId('chat-options-trigger').click()
  await page.getByTestId('chat-agent-settings').click()
  const limit = page.getByTestId('settings-run-time-limit')
  await limit.click()
  const choice = page.getByRole('option').nth(1)
  const chosen = (await choice.textContent())?.trim() ?? ''
  await choice.click()
  await expect(limit).toContainText(chosen)

  // The address keeps the page: Settings opens again on the agent's.
  await page.reload()
  await expect(limit).toBeVisible({ timeout: 15_000 })
  await expect(limit).toContainText(chosen)
})
