import { test, expect } from '#tests/helpers/chat/fixture'

test('without a way to dictate, the microphone says why in the field and offers to connect OpenAI', async ({
  configuredChat: chat,
  page
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'SpeechRecognition', { value: undefined })
    Object.defineProperty(window, 'webkitSpeechRecognition', { value: undefined })
  })
  await page.reload()
  await chat.chatTab.click()

  await page.getByTestId('chat-dictate').click()
  const problem = page.getByTestId('chat-dictation-problem')
  await expect(problem).toBeVisible()
  await expect(problem.getByTestId('chat-dictation-settings')).toHaveRole('button')
  await problem
    .locator('xpath=ancestor::*[@data-slot="input-group"][1]')
    .screenshot({ path: test.info().outputPath('dictation-problem.png') })

  // Typing clears it, as does starting again.
  await page.getByTestId('chat-input').fill('A pricing page')
  await expect(problem).toHaveCount(0)
})
