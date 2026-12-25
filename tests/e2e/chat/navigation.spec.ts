import { expect, test } from '#tests/helpers/chat/fixture'
import { boxOf } from '#tests/helpers/editor/session'

test('⌘J opens and closes the agent', async ({ chat, page }) => {
  await chat.chatTab.waitFor()
  for (const state of ['active', 'inactive']) {
    await page.keyboard.press('ControlOrMeta+j')
    await expect(chat.chatTab).toHaveAttribute('data-state', state)
  }
})

test('without a model the chat leads to Settings, and is ready on the way back', async ({
  chat,
  page
}) => {
  await chat.chatTab.click()
  await expect(page.getByText('To chat, connect an AI provider first.')).toBeVisible()
  await expect(page.getByTestId('provider-setup-open-settings')).toBeVisible()
  await expect(chat.apiKeyInput).toBeHidden()

  await chat.configureOpenRouter('sk-or-test-key-12345')
  const heading = page.getByRole('heading', { name: 'What do you want to create?' })
  await expect(heading).toBeVisible()
  const panel = await boxOf(page.getByTestId('chat-empty-state'))
  const first = await boxOf(heading)
  const last = await boxOf(page.getByTestId('project-knowledge'))
  const [above, below] = [first.y - panel.y, panel.y + panel.height - last.y - last.height]
  expect(Math.abs(above - below)).toBeLessThanOrEqual(2)
})
