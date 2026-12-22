import { expect, test } from '@playwright/test'

import { openStory } from '#tests/helpers/storybook'

test('a label stays on one line, Chinese too, unless it is allowed to wrap', async ({ page }) => {
  const root = await openStory(page, 'design-system-actions-button--constrained-labels')
  for (const [label, whiteSpace] of [
    ['保存设置', 'nowrap'],
    ['A deliberately wrapping action label', 'normal']
  ]) {
    const button = root.getByRole('button', { name: label })
    await expect(button).toBeVisible()
    await expect(button).toHaveCSS('white-space', whiteSpace)
  }
})
