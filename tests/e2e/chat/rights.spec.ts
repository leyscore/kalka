import { test, expect } from '#tests/helpers/chat/fixture'

test('the rights chosen under the field stay after a reload and show in Settings', async ({
  configuredChat: chat,
  page
}) => {
  const options = page.getByTestId('chat-options-trigger')
  const blocked = page.getByTestId('chat-options').getByRole('button', { name: 'Blocked' })
  await options.click()
  await page.getByTestId('chat-access-read').click()
  await blocked.click()

  await page.reload()
  await chat.chatTab.click()
  await expect(options).toHaveAttribute('data-restricted', 'true')
  await options.click()
  await expect(page.getByTestId('chat-access-read')).toBeChecked()
  await expect(blocked).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('chat-agent-settings').click()
  await expect(page.getByTestId('settings-agent-access')).toContainText('Look only')
  await expect(page.getByTestId('settings-agent-web')).toContainText('Blocked')
})

test('the options stay inside the field of a narrow chat', async ({
  configuredChat: chat,
  page
}) => {
  void chat
  const field = await page
    .locator('[data-slot="input-group"]')
    .filter({ has: page.getByTestId('chat-options-trigger') })
    .boundingBox()
  const options = await page.getByTestId('chat-options-trigger').boundingBox()
  if (!field || !options) throw new Error('The chat field is not on screen')
  expect(options.y + options.height).toBeLessThanOrEqual(field.y + field.height)
  expect(options.x + options.width).toBeLessThanOrEqual(field.x + field.width)
})
