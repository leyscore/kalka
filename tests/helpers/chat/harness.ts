import type { Page } from '@playwright/test'

import type * as Theme from '@/app/shell/theme'

/** The AI panel of an open editor, as a person uses it. */
export class ChatHarness {
  readonly chatTab
  readonly input
  readonly sendButton
  readonly profileTrigger
  readonly apiKeyInput

  constructor(readonly page: Page) {
    this.chatTab = page.getByRole('tab', { name: 'AI' })
    this.input = page.getByRole('textbox', { name: 'Describe a change' })
    this.sendButton = page.getByTestId('chat-send-button')
    this.profileTrigger = page.getByTestId('chat-profile-selector')
    this.apiKeyInput = page.getByTestId('provider-settings-api-key')
  }

  /** The latest message from the person, or from the agent. */
  userMessage = () => this.page.getByTestId('chat-message-user').last()
  assistantMessage = () => this.page.getByTestId('chat-message-assistant').last()

  /** Opens the app in the dark theme, whatever the machine prefers. */
  async open(): Promise<void> {
    await this.page.goto('/')
    await this.page.evaluate(async () => {
      const path = '/src/app/shell/theme.ts'
      const { useAppTheme }: typeof Theme = await import(path)
      useAppTheme().setTheme('dark')
    })
    await this.page.locator('html[data-theme="dark"]').waitFor()
  }

  /** Goes from the empty chat to the settings, sets a model of OpenRouter up, and comes back. */
  async configureOpenRouter(apiKey: string): Promise<void> {
    const { page } = this
    await this.chatTab.click()
    await page.getByTestId('provider-setup-open-settings').click()
    await page.locator('[data-model-id]').first().click()

    await page.getByTestId('settings-model-provider').click()
    await page.getByRole('option', { name: 'OpenRouter' }).click()
    await page.getByLabel('Name').fill('Claude Sonnet')
    await this.apiKeyInput.fill(apiKey)
    await page.getByRole('button', { name: 'Save model' }).click()

    await page.getByTestId('app-settings-back').click()
    await this.input.waitFor()
  }

  async submit(request: string): Promise<void> {
    await this.input.fill(request)
    await this.input.press('Enter')
  }
}
