import { expect, test } from '@playwright/test'

import { openStory } from '#tests/helpers/storybook'

for (const theme of ['light', 'dark'] as const) {
  test(`the row under the pointer stays clear of the selected one, ${theme}`, async ({ page }) => {
    const root = await openStory(page, 'app-editor-layer-tree--virtualized', theme)
    await root.getByRole('treeitem').nth(1).hover()
    await expect(root).toHaveScreenshot(`layer-tree-adjacent-hover-${theme}.png`)
  })
}
