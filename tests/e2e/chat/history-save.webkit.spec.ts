import { expect, test } from '#tests/helpers/chat/fixture'

// Playwright runs WebKit as a private window, whose storage refuses pictures: a conversation
// that has one must be saved all the same.
test('a private window keeps saving a conversation that has a picture', async ({
  configuredChat: chat,
  page
}) => {
  await chat.input.fill('Use this image for the hero')
  await chat.attach('tests/fixtures/vectorize/pilot_avatar.png')
  await chat.sendButton.click()
  await expect(chat.sentAttachment('pilot_avatar.png')).toBeVisible()
  await chat.submit('And a caption below it')
  await expect(chat.assistantMessage()).toBeVisible()

  const saved = () =>
    page.evaluate(async () => {
      const path = '/src/app/ai/chat/history/idb.ts'
      const { createConversationStore } = await import(path)
      const store = createConversationStore()
      const [latest] = await store.list(undefined)
      const conversation = latest && (await store.read(latest.id))
      const messages: { displayText?: string }[] = conversation?.messages ?? []
      return messages.map(({ displayText }) => displayText)
    })
  await expect.poll(saved).toContain('And a caption below it')
  await expect(page.getByText(/Chat history could not be saved/)).toHaveCount(0)
})
