import { test, expect } from '#tests/helpers/chat/fixture'

test.beforeEach(async ({ page }) => {
  // No browser recognizer, so dictation uses Kalka's own model on the computer.
  await page.addInitScript(() => {
    Object.defineProperty(window, 'SpeechRecognition', { value: undefined })
    Object.defineProperty(window, 'webkitSpeechRecognition', { value: undefined })
  })
})

test('the first dictation downloads the voice model, saying so in the field, and offers to try again if it fails', async ({
  configuredChat: chat,
  page
}) => {
  // The model's host is out of reach here, so its download stalls and then gives up.
  await page.reload()
  await chat.chatTab.click()

  await page.getByTestId('chat-dictate').click()
  const preparing = page.getByTestId('chat-dictation-preparing')
  await expect(preparing).toBeVisible()
  await expect(preparing.getByRole('progressbar')).toBeVisible()
  await preparing
    .locator('xpath=ancestor::*[@data-slot="input-group"][1]')
    .screenshot({ path: test.info().outputPath('dictation-preparing.png') })

  const problem = page.getByTestId('chat-dictation-problem')
  await expect(problem).toBeVisible({ timeout: 40_000 })
  await expect(problem.getByTestId('chat-dictation-retry')).toHaveRole('button')
  await problem
    .locator('xpath=ancestor::*[@data-slot="input-group"][1]')
    .screenshot({ path: test.info().outputPath('dictation-problem.png') })

  // Typing clears it.
  await page.getByTestId('chat-input').fill('A pricing page')
  await expect(problem).toHaveCount(0)
})
