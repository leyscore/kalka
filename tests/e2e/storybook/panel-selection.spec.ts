import { expect, test } from '@playwright/test'

import { openStory } from '#tests/helpers/storybook'

for (const theme of ['light', 'dark'] as const) {
  test(`a section changes its header with the selection, ${theme}`, async ({ page }) => {
    const root = await openStory(
      page,
      'design-system-layout-panel-foundation--selection-transition',
      theme
    )
    const other = root.getByRole('button', { name: 'Switch selection' })
    const remove = root.getByRole('button', { name: 'Remove auto layout' })
    await other.click()
    await expect(remove).toBeVisible()
    await expect(root).toHaveScreenshot(`selection-header-${theme}.png`)
    await other.click()
    await expect(remove).toHaveCount(0)
  })
}
