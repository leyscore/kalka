import { expect, test } from '@playwright/test'

import { browserHolding, PREFERENCES } from '#tests/helpers/editor/browser-state'
import { openEditor } from '#tests/helpers/open-editor'

for (const animations of ['system', 'off']) {
  test.describe(`mobile toolbar with animations ${animations}`, () => {
    test.use({
      storageState: browserHolding({ [PREFERENCES]: { version: 1, appearance: { animations } } })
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
