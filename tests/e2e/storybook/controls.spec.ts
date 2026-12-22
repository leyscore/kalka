import { expect, test } from '@playwright/test'

import { openStory, type StoryTheme } from '#tests/helpers/storybook'

const COLOR_MATRIX = 'design-system-actions-button--color-matrix'

/** The stories of each control, by the start of their ids. */
const CONTROLS: Record<string, string[]> = {
  'app-editor-mobile-hud-actions': ['default'],
  'app-editor-properties-layout-alignment': ['default'],
  'app-editor-toolbar': ['default'],
  'app-home-document-entry': ['default', 'disabled', 'list', 'long-name'],
  'app-settings-mcp-failure-alert': ['all-reasons'],
  'app-settings-tool-access-list': ['mixed-access'],
  'design-system-actions-button': ['color-matrix', 'constrained-labels'],
  'design-system-inputs-input': ['default'],
  'design-system-inputs-preset-number': ['custom-selected'],
  'design-system-layout-collapsible': ['collapsed'],
  'design-system-lists-action-row': ['default'],
  'design-system-navigation-tabs': ['constrained-labels'],
  'design-system-paint-fill-swatch': ['default', 'gradient', 'image-placeholder', 'transparent']
}

const THEMES: StoryTheme[] = ['light', 'dark']

for (const theme of THEMES) {
  for (const [control, stories] of Object.entries(CONTROLS)) {
    for (const story of stories) {
      const id = `${control}--${story}`
      test(`${id} fits its box in the ${theme} theme`, async ({ page }) => {
        const crashes: Error[] = []
        page.on('pageerror', (error) => crashes.push(error))
        const root = await openStory(page, id, theme)
        const usable = ['button', 'tab', 'combobox', 'spinbutton'] as const
        const [first, ...others] = usable.map((role) => root.getByRole(role))
        await expect(others.reduce((any, one) => any.or(one), first).first()).toBeVisible()
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme)

        await page.evaluate(() => document.fonts.ready)
        const spill = await root.evaluate((box) => box.scrollWidth - box.clientWidth)
        expect(spill).toBeLessThanOrEqual(0)
        // One picture has every color of a theme, so the other stories need none.
        if (id === COLOR_MATRIX) await expect(root).toHaveScreenshot(`${id}-${theme}.png`)
        expect(crashes).toEqual([])
      })
    }
  }
}

test('a swatch tells whether its picker is open', async ({ page }) => {
  await openStory(page, 'design-system-paint-fill-swatch--popover-composition')
  const swatch = page.getByRole('button', { name: 'Fill', exact: true })
  const expectOpen = async (open: boolean) => {
    await expect(swatch).toHaveAttribute('aria-expanded', String(open))
    await expect(swatch).toHaveAttribute('data-state', open ? 'open' : 'closed')
  }
  await expectOpen(false)
  await swatch.click()
  await expectOpen(true)
  await page.keyboard.press('Escape')
  await expectOpen(false)
})

test('Tab reaches the first action of a row', async ({ page }) => {
  const root = await openStory(page, 'design-system-lists-action-row--default')
  const action = root.getByRole('button').first()
  await expect(action).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(action).toBeFocused()
})
