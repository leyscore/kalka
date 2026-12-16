import { test, expect } from '#tests/helpers/chat/fixture'

test('the time limit chosen from the chat’s gear stays chosen after a reload, and Settings shows it', async ({
  configuredChat: chat,
  page
}) => {
  await page.getByTestId('chat-options-trigger').click()
  const choices = page.getByTestId('chat-options-menu').getByRole('menuitemradio')
  await expect(choices.first()).toHaveAttribute('aria-checked', 'true')
  const chosen = (await choices.nth(1).textContent())?.trim() ?? ''
  await choices.nth(1).click()

  await page.reload()
  await chat.chatTab.click()
  await page.getByTestId('chat-options-trigger').click()
  await expect(
    page.getByTestId('chat-options-menu').getByRole('menuitemradio').nth(1)
  ).toHaveAttribute('aria-checked', 'true')
  await page.getByTestId('provider-settings-trigger').click()
  // Chat options wait folded under Kalka AI.
  await page.getByTestId('settings-chat-options').getByRole('button').first().click()
  await expect(page.getByTestId('settings-run-time-limit')).toContainText(chosen)
})
