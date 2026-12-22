import { expect, type Locator, type Page } from '@playwright/test'

/** The assistant panel, by what a person does in it. */
export class ChatHarness {
  readonly input: Locator
  readonly sendButton: Locator
  readonly profileTrigger: Locator
  readonly chatTab: Locator
  readonly apiKeyInput: Locator
  readonly toast: Locator
  /** The conversation, which scrolls. */
  readonly transcript: Locator

  constructor(readonly page: Page) {
    this.input = page.getByRole('textbox', { name: 'Describe a change' })
    this.sendButton = page.getByTestId('chat-send-button')
    this.profileTrigger = page.getByTestId('chat-profile-selector')
    this.chatTab = page.getByRole('tab', { name: 'AI' })
    this.apiKeyInput = page.getByTestId('provider-settings-api-key')
    this.toast = page.locator('[data-slot="toast"]')
    this.transcript = page.getByTestId('chat-panel').locator('[data-reka-scroll-area-viewport]')
  }

  /** Every message of one side, oldest first. */
  messages = (from: 'user' | 'assistant') => this.page.getByTestId(`chat-message-${from}`)
  userMessage = () => this.messages('user').last()
  assistantMessage = () => this.messages('assistant').last()

  async open(): Promise<void> {
    await this.page.goto('/')
    await this.setTheme('dark')
  }

  async setTheme(theme: 'light' | 'dark'): Promise<void> {
    await this.page.evaluate(async (wanted) => {
      const path = '/src/app/shell/theme.ts'
      const { useAppTheme } = await import(path)
      useAppTheme().setTheme(wanted)
    }, theme)
    await expect(this.page.locator('html')).toHaveAttribute('data-theme', theme)
  }

  async submit(text: string): Promise<void> {
    await this.input.fill(text)
    await this.input.press('Enter')
  }

  /** Sends `text` and waits until an answer to it shows. */
  async ask(text: string): Promise<void> {
    const answers = await this.messages('assistant').count()
    await this.submit(text)
    await expect(this.messages('assistant')).toHaveCount(answers + 1)
  }

  // Conversations

  /** Starts another conversation, and waits until the last one is off the panel. */
  async newChat(): Promise<void> {
    await this.page.getByRole('button', { name: 'New chat', exact: true }).first().click()
    await expect(this.messages('user')).toHaveCount(0)
  }

  get history(): Locator {
    return this.page.getByRole('button', { name: 'Conversation history', exact: true })
  }

  get actions(): Locator {
    return this.page.getByRole('button', { name: 'Conversation actions' })
  }

  /** A conversation in the open history, by the words its title holds. */
  conversation = (title: string) => this.page.getByRole('button', { name: new RegExp(title) })

  /** Reloads the app and lists every conversation saved, whichever document it belongs to. */
  async reloadToHistory(): Promise<void> {
    await this.page.reload()
    await this.chatTab.click()
    await this.history.click()
    await this.page.getByRole('button', { name: 'All documents', exact: true }).click()
  }

  // Attachments

  async attach(...files: string[]): Promise<void> {
    const choosing = this.page.waitForEvent('filechooser')
    await this.page.getByRole('button', { name: 'Attach', exact: true }).click()
    await this.page.getByRole('button', { name: 'An image or a screenshot' }).click()
    await (await choosing).setFiles(files)
  }

  /** What the last message was sent with. */
  sentAttachment = (name: string) =>
    this.userMessage().getByRole('button', { name: `View attachment ${name}` })

  // Settings

  async openSettings(): Promise<void> {
    await this.page.getByTestId('chat-options-trigger').click()
    await this.page.getByTestId('chat-agent-settings').click()
  }

  /** Opens the first model of the list, from the chat. */
  async openModel(): Promise<void> {
    await this.openSettings()
    await this.page.getByTestId('settings-section-ai').click()
    await this.page.locator('[data-model-id]').first().click()
  }

  readonly closeSettings = () => this.page.getByTestId('app-settings-back').click()

  async saveModel(): Promise<void> {
    await this.page.getByRole('button', { name: 'Save model' }).click()
    await this.closeSettings()
  }

  /** Sets a first model up from the empty chat, reached with `apiKey`. */
  async configureOpenRouter(apiKey: string): Promise<void> {
    const { page } = this
    // On an open panel, its tab closes it.
    if ((await this.chatTab.getAttribute('data-state')) !== 'active') await this.chatTab.click()
    await page.getByTestId('provider-setup-open-settings').click()
    await page.locator('[data-model-id]').first().click()
    await page.getByTestId('settings-model-provider').click()
    await page.getByRole('option', { name: 'OpenRouter' }).click()
    await page.getByLabel('Name').fill('Claude Sonnet')
    await this.apiKeyInput.fill(apiKey)
    await this.saveModel()
    await expect(this.input).toBeVisible()
  }
}
