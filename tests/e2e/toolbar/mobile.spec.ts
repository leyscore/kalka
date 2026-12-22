import { expect, test } from '@playwright/test'

import { openEditor } from '#tests/helpers/open-editor'

/** The browser's storage with only this animation preference saved for the app at `baseURL`. */
function savedPreference(baseURL: string, animations: string) {
  const value = JSON.stringify({ version: 1, appearance: { animations } })
  const { origin } = new URL(baseURL)
  return {
    cookies: [],
    origins: [{ origin, localStorage: [{ name: 'kalka:preferences:v1', value }] }]
  }
}

for (const animations of ['system', 'off']) {
  test.describe(`mobile toolbar with animations ${animations}`, () => {
    test.use({
      storageState: async ({ baseURL }, use) => {
        if (!baseURL) throw new Error('Browser test baseURL is required')
        await use(savedPreference(baseURL, animations))
      }
    })

    test('retains keyboard navigation', async ({ page }) => {
      const canvas = await openEditor(page, 'phone')
      const part = (name: string) => page.getByTestId(`mobile-toolbar-${name}`)
      const [tools, edit] = [part('tools'), part('edit')]
      await expect(part('container')).toHaveAttribute('role', 'toolbar')
      await expect(tools).toBeVisible()

      // Each arrow replaces one row of buttons with the other; the old one leaves the page.
      for (const { arrow, shown, gone } of [
        { arrow: 'next', shown: edit, gone: tools },
        { arrow: 'prev', shown: tools, gone: edit }
      ]) {
        await part(arrow).click()
        await expect(shown).toBeVisible()
        await expect(gone).toHaveCount(0)
        const buttons = shown.getByRole('button')
        await expect(buttons.first()).toHaveAttribute('aria-label', /.+/)
        await buttons.first().focus()
        await buttons.first().press('ArrowRight')
        await expect(buttons.nth(1)).toBeFocused()
      }
      canvas.assertNoErrors()
    })
  })
}
