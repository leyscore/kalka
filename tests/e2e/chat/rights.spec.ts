import { test, expect } from '#tests/helpers/chat/fixture'

test('the rights chosen under the field stay after a reload and show in Settings', async ({
  configuredChat: chat,
  page
}) => {
  await page.getByTestId('chat-access-trigger').click()
  await page.getByTestId('chat-access-read').click()
  await page.getByTestId('chat-web-trigger').click()
  await page.getByTestId('chat-web-off').click()

  await page.reload()
  await chat.chatTab.click()
  await expect(page.getByTestId('chat-access-trigger')).toHaveAttribute('data-restricted', 'true')
  await page.getByTestId('chat-web-trigger').click()
  await expect(page.getByTestId('chat-web-off')).toBeChecked()
  await page.keyboard.press('Escape')

  await page.getByTestId('chat-access-trigger').click()
  await page.getByTestId('chat-agent-settings').click()
  await expect(page.getByTestId('settings-agent-access')).toContainText('Look only')
  await expect(page.getByTestId('settings-agent-web')).toContainText('Blocked')
})

test('the rights stay inside the field of a narrow chat', async ({
  configuredChat: chat,
  page
}) => {
  void chat
  const field = await page
    .locator('[data-slot="input-group"]')
    .filter({ has: page.getByTestId('chat-access-trigger') })
    .boundingBox()
  const web = await page.getByTestId('chat-web-trigger').boundingBox()
  if (!field || !web) throw new Error('The chat field is not on screen')
  expect(web.y + web.height).toBeLessThanOrEqual(field.y + field.height)
  expect(web.x + web.width).toBeLessThanOrEqual(field.x + field.width)
})
