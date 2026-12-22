import { expect, test } from '@playwright/test'

import { openStory } from '#tests/helpers/storybook'

test('arrows walk over the nine alignments, and Space takes one', async ({ page }) => {
  await openStory(page, 'app-editor-properties-layout-alignment--default')
  const cell = (name: string) => page.getByRole('button', { name, exact: true })
  const start = cell('Top left')
  await start.focus()
  for (const [key, reached] of [
    ['ArrowRight', 'Top center'],
    ['ArrowDown', 'Middle center']
  ]) {
    await page.keyboard.press(key)
    await expect(cell(reached)).toBeFocused()
    // Walking alone changes nothing.
    await expect(start).toHaveAttribute('aria-pressed', 'true')
  }

  await page.keyboard.press('Space')
  await expect(cell('Middle center')).toHaveAttribute('aria-pressed', 'true')
  await expect(start).toHaveAttribute('aria-pressed', 'false')

  for (const [key, reached] of [
    ['End', 'Bottom right'],
    // There is nothing further right.
    ['ArrowRight', 'Bottom right'],
    ['Home', 'Top left']
  ]) {
    await page.keyboard.press(key)
    await expect(cell(reached)).toBeFocused()
  }
})
