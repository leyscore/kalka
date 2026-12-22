import { expect, type Locator, type Page } from '@playwright/test'

import { pickMoreTool } from '#tests/helpers/editor/more-tools'
import { propertyField } from '#tests/helpers/properties'

/** The only icon set there is in these tests, as Iconify describes one. */
const TEST_ICONS = {
  prefix: 'test',
  width: 24,
  height: 24,
  icons: {
    square: { body: '<path fill="currentColor" d="M2 2h20v20H2z"/>' },
    ring: { body: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor"/>' }
  }
}

/** What the app asked of Iconify since the last `forget`. */
export class IconRequests {
  /** The set each search was limited to, or null for a search of every set. */
  searches: (string | null)[] = []
  /** How many times artwork was downloaded. */
  downloads = 0

  /** Answers for Iconify in this page, so icons need no network. */
  async answer(page: Page): Promise<this> {
    const about = { name: 'Test Icons', total: 2 }
    const answers: Record<string, (url: URL) => object> = {
      '/search': (url) => {
        this.searches.push(url.searchParams.get('prefix'))
        return { icons: ['test:square', 'test:ring'], total: 2, collections: { test: about } }
      },
      '/collections': () => ({ test: { ...about, license: { title: 'MIT' } } }),
      '/collection': () => ({ uncategorized: Object.keys(TEST_ICONS.icons) })
    }
    await page.route('https://api.iconify.design/**', (route) => {
      const url = new URL(route.request().url())
      if (url.pathname in answers) return route.fulfill({ json: answers[url.pathname](url) })
      this.downloads += 1
      return route.fulfill({ json: TEST_ICONS })
    })
    return this
  }

  forget(): void {
    this.searches = []
    this.downloads = 0
  }
}

/** The dialog an icon is picked in, to insert one or to swap the selected one. */
export class IconPicker {
  readonly dialog: Locator

  constructor(
    private readonly page: Page,
    name: 'Insert icon' | 'Swap icon'
  ) {
    this.dialog = page.getByRole('dialog', { name })
  }

  get icons(): Locator {
    return this.dialog.getByRole('option')
  }

  icon(name: string, group?: string): Locator {
    const among = group ? this.dialog.getByRole('group', { name: group }) : this.dialog
    return among.getByRole('option', { name })
  }

  async search(words: string): Promise<void> {
    await expect(this.dialog).toBeVisible()
    await this.dialog.getByRole('textbox').fill(words)
  }

  async pick(name: string): Promise<void> {
    await this.search('shape')
    await this.icon(name).click()
    await expect(this.dialog).toBeHidden()
  }

  async dismiss(): Promise<void> {
    await this.page.keyboard.press('Escape')
    await expect(this.dialog).toBeHidden()
  }
}

/** Inserts an icon from the toolbar, and waits until the panel is about it. */
export async function insertIcon(page: Page, name: string): Promise<void> {
  await pickMoreTool(page, 'insert-icon')
  await new IconPicker(page, 'Insert icon').pick(name)
  await expect(propertyField(page, 'icon-name')).toContainText(name)
}
