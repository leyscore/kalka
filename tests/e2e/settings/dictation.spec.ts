import { expect, test } from '#tests/helpers/chat/fixture'

test.use({
  launchOptions: {
    args: [
      '--enable-unsafe-swiftshader',
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream'
    ]
  },
  permissions: ['microphone']
})

test('Dictation connects a service, uses it, and goes back once its key is forgotten', async ({
  configuredChat: chat,
  page
}) => {
  void chat
  await page.goto('/settings/dictation')
  const panel = page.getByTestId('settings-dictation-panel')
  const engine = panel.getByTestId('settings-dictation-engine')
  const key = page.getByTestId('settings-key-dialog')
  await expect(engine).toContainText('Automatic', { timeout: 15_000 })
  await expect(panel.getByTestId('settings-dictation-computer')).toContainText('Whisper Base')

  await panel.getByRole('button', { name: 'Connect: Groq' }).click()
  await key.getByLabel('API key').fill('gsk-test')
  await key.getByRole('button', { name: 'Save' }).click()
  await expect(engine).toContainText('Groq')
  await expect(panel.getByText('Your voice is sent to Groq, with your key.')).toBeVisible()

  await panel.getByRole('button', { name: 'Edit: Groq' }).click()
  await expect(key.getByLabel('API key')).not.toHaveValue('gsk-test')
  await key.getByRole('button', { name: 'Clear' }).click()
  await key.getByRole('button', { name: 'Save' }).click()
  await expect(engine).toContainText('Automatic')
  await expect(panel.getByRole('button', { name: 'Connect: Groq' })).toBeVisible()
})

test('Dictation tries the engine on a sentence and shows what it heard', async ({
  configuredChat: chat,
  page
}) => {
  void chat
  await page.goto('/settings/dictation')
  const attempt = page.getByTestId('settings-dictation-try')
  await expect(attempt).toHaveText('Speak', { timeout: 15_000 })
  await page.evaluate(async () => {
    const path = '/src/app/ai/dictation/prepare.ts'
    const prepare = await import(path)
    prepare.setTestTranscriber(async () => 'A calm pricing page')
  })
  await attempt.click()
  await expect(attempt).toHaveText('Stop')
  await page.waitForTimeout(500)
  await attempt.click()
  await expect(page.getByTestId('settings-dictation-heard')).toContainText('A calm pricing page')
})
