import { test, expect } from '#tests/helpers/chat/fixture'

test('the time limit chosen in the agent’s settings stays chosen after a reload', async ({
  configuredChat: chat,
  page
}) => {
  const openLimit = async () => {
    await page.getByTestId('chat-access-trigger').click()
    await page.getByTestId('chat-agent-settings').click()
    return page.getByTestId('settings-run-time-limit')
  }
  const limit = await openLimit()
  await limit.click()
  const choice = page.getByRole('option').nth(1)
  const chosen = (await choice.textContent())?.trim() ?? ''
  await choice.click()
  await expect(limit).toContainText(chosen)

  await page.reload()
  await chat.chatTab.click()
  await expect(await openLimit()).toContainText(chosen)
})
