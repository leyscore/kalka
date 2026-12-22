import { expect, test } from '#tests/helpers/chat/fixture'

test('⌘J opens and closes the agent', async ({ chat, page }) => {
  await chat.chatTab.waitFor()
  for (const state of ['active', 'inactive']) {
    await page.keyboard.press('Meta+j')
    await expect(chat.chatTab).toHaveAttribute('data-state', state)
  }
})

test('without a model the chat leads to Settings, and is ready on the way back', async ({
  chat,
  page
}) => {
  await chat.chatTab.click()
  await expect(page.getByText('Connect an AI provider to start chatting.')).toBeVisible()
  await expect(page.getByTestId('provider-setup-open-settings')).toBeVisible()
  await expect(chat.apiKeyInput).toBeHidden()

  await chat.configureOpenRouter('sk-or-test-key-12345')
  await expect(page.getByText('Describe what you want to create or change.')).toBeVisible()
})
