import { test as base, expect, type Locator, type Page } from '@playwright/test'

import { openEditor, type EditorSession } from '#tests/helpers/editor/session'

/** The pages of Settings, as its sidebar names them in English. */
export type SettingsPageName =
  | 'Account'
  | 'Agent'
  | 'Appearance'
  | 'Diagnostics'
  | 'Editing'
  | 'Images and photos'
  | 'MCP'
  | 'Models'
  | 'Shared storage'

/** What a person types to add a model. Its model is the provider's first one. */
export interface ModelPlan {
  name: string
  provider: string
  key?: string
}

/** What a person types to add a connection to an MCP server. `token` picks that way to sign in. */
export interface ConnectionPlan {
  name?: string
  url?: string
  used?: boolean
  token?: string
}

/** Below this width the pages of Settings wait behind the menu button. */
const PHONE_WIDTH = 640

/** Settings, as a person goes through it: open it, turn to a page, fill in what is there, leave. */
export class SettingsDesk {
  readonly page: Page
  readonly window: Locator

  constructor(readonly editor: EditorSession) {
    this.page = editor.page
    this.window = this.page.getByTestId('app-settings')
  }

  /** Opens Settings with its shortcut, on the page named. */
  async open(name?: SettingsPageName): Promise<void> {
    await this.editor.press('Mod+,')
    await expect(this.window).toBeVisible()
    if (name) await this.turnTo(name)
  }

  /** Turns to a page of Settings from its sidebar. */
  async turnTo(name: SettingsPageName): Promise<void> {
    if (this.onPhone) await this.window.getByTestId('shell-menu').click()
    await this.tab(name).click()
  }

  /** Goes back to the document. */
  async leave(): Promise<void> {
    const way = this.onPhone ? 'app-settings-close' : 'app-settings-back'
    await this.page.getByTestId(way).click()
    await expect(this.window).toBeHidden()
  }

  /** Loads the app again. Settings has an address, so it is open again if it was open. */
  async reload(): Promise<void> {
    await this.page.reload()
    await this.editor.canvas.waitForInit()
  }

  /** Closes Settings, loads the app again and comes back to a page: what shows was kept. */
  async comeBack(name: SettingsPageName): Promise<void> {
    await this.leave()
    await this.reload()
    await this.open(name)
  }

  tab(name: string): Locator {
    return this.page.getByRole('tab', { name, exact: true })
  }

  button(name: string | RegExp): Locator {
    return this.window.getByRole('button', { name, exact: true })
  }

  toggle(name: string): Locator {
    return this.window.getByRole('switch', { name, exact: true })
  }

  field(name: string): Locator {
    return this.window.getByRole('textbox', { name, exact: true })
  }

  /** A list to choose from, which shows its current choice. */
  choice(name: string): Locator {
    return this.window.getByRole('combobox', { name, exact: true })
  }

  /** The setting whose row says `words`: its name, its explanation and its control. */
  setting(words: string): Locator {
    return this.window.locator('[data-slot="settings-row"]').filter({ hasText: words })
  }

  /** The question asked before something is lost. */
  get question(): Locator {
    return this.page.getByRole('alertdialog')
  }

  /** Picks an option of a list by its label, or the first one there is. */
  async pick(list: Locator, option?: string): Promise<void> {
    await list.click()
    const options = this.page.getByRole('option')
    await (option ? options.and(this.page.getByRole('option', { name: option })) : options)
      .first()
      .click()
  }

  /** The row of a saved model. */
  model(name: string): Locator {
    return this.page
      .getByTestId('settings-model-list')
      .locator('[data-model-id]')
      .filter({ hasText: name })
  }

  /** The API key field of a model. */
  get modelKey(): Locator {
    return this.page.getByTestId('provider-settings-api-key')
  }

  /** Fills in a new model, up to the button that saves it. */
  async draftModel({ name, provider, key }: ModelPlan): Promise<void> {
    await this.page.getByTestId('settings-add-model').click()
    await this.field('Name').fill(name)
    await this.pick(this.page.getByTestId('settings-model-provider'), provider)
    await this.pick(this.window.getByLabel('Model ID').first())
    if (key) await this.modelKey.fill(key)
  }

  /** Opens the form of a new MCP connection and fills in what is given. */
  async draftConnection({ name, url, used, token }: ConnectionPlan = {}): Promise<void> {
    await this.button('Add connection').click()
    if (name !== undefined) await this.field('Connection name').fill(name)
    if (url !== undefined) await this.field('MCP server URL').fill(url)
    if (used) await this.toggle('Use with the AI and agents').click()
    if (token === undefined) return
    await this.button('Token').click()
    await this.window.getByLabel('Bearer token', { exact: true }).fill(token)
  }

  /** Expects a field to be the first one refused: marked, explained and holding the keyboard. */
  async expectRefused(field: Locator, why: string | RegExp): Promise<void> {
    await expect(field).toBeFocused()
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await expect(field).toHaveAccessibleDescription(why)
  }

  private get onPhone(): boolean {
    return (this.page.viewportSize()?.width ?? Infinity) < PHONE_WIDTH
  }
}

/**
 * Runs part of a story while the device refuses to store any key, as a locked keychain does, then
 * lets it store them again.
 */
export async function whileKeysCannotBeStored(
  page: Page,
  story: () => Promise<void>
): Promise<void> {
  const lock = await page.evaluateHandle(async () => {
    const path = '/src/app/settings/credentials/app.ts'
    const { manager } = (await import(path)).appCredentialServices
    const store = manager.set
    manager.set = () => Promise.reject(new Error('The keychain is locked'))
    return { open: () => void (manager.set = store) }
  })
  try {
    await story()
  } finally {
    await lock.evaluate((keychain) => keychain.open())
    await lock.dispose()
  }
}

/** A test with an editor of its own, in a fresh browser, and its Settings. */
export const test = base.extend<{ settings: SettingsDesk }>({
  settings: async ({ page }, use) => use(new SettingsDesk(await openEditor(page)))
})

export { expect }
