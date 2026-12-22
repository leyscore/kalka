import { expect, test } from '#tests/helpers/chat/fixture'

test('there is nothing to send until something is written', async ({ configuredChat: chat }) => {
  await expect(chat.sendButton).toBeDisabled()
  await chat.input.fill('Make a red rectangle')
  await expect(chat.sendButton).toBeEnabled()
})

test('the field grows with what is written', async ({ configuredChat: chat }) => {
  const height = () => chat.input.evaluate((field) => field.clientHeight)
  await chat.input.fill('One line')
  const oneLine = await height()
  await chat.input.fill('Line\n'.repeat(8))
  await expect.poll(height).toBeGreaterThan(oneLine)
})

test('Enter sends, and Shift+Enter starts a new line', async ({ configuredChat: chat }) => {
  await chat.input.fill('First line')
  await chat.input.press('Shift+Enter')
  await chat.input.pressSequentially('Second line')
  await expect(chat.input).toHaveValue('First line\nSecond line')
  await expect(chat.messages('user')).toHaveCount(0)

  await chat.input.press('Enter')
  await expect(chat.userMessage()).toHaveText(/^First line\s+Second line$/)
  await expect(chat.input).toHaveValue('')
})
