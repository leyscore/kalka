import { expect, test } from '@playwright/test'

import { openStory } from '#tests/helpers/storybook'

const INPUT = 'design-system-inputs-input'

for (const theme of ['light', 'dark'] as const) {
  test(`a long search keeps room for its clear button in the ${theme} theme`, async ({ page }) => {
    const root = await openStory(page, `${INPUT}--default`, theme)
    await page
      .getByRole('searchbox', { name: 'Search files' })
      .fill('A long file name with a clear action')
    await expect(page.getByRole('button', { name: 'Clear search' })).toBeVisible()
    await expect(root).toHaveScreenshot(`populated-search-${theme}.png`)
  })
}

test('a button that appears while typing does not take the keyboard', async ({ page }) => {
  await openStory(page, `${INPUT}--conditional-trailing`)
  const field = page.getByRole('textbox', { name: 'Conditional trailing input' })
  await field.click()
  // The button shows from the first letter on, so the others tell whether the field kept focus.
  await field.press('a')
  await expect(page.locator('#storybook-root').getByRole('button')).toBeVisible()
  await page.keyboard.type('bcd')
  await expect(field).toHaveValue('abcd')
})

test('a search is cleared, focused and selected from its buttons', async ({ page }) => {
  await openStory(page, `${INPUT}--default`)
  const search = page.getByRole('searchbox', { name: 'Search files' })
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click()

  await search.fill('Design system')
  await press('Clear search')
  await expect(search).toHaveValue('')
  await expect(search).toBeFocused()

  await search.fill('Second search')
  await press('Focus search')
  await expect(search).toBeFocused()
  await expect(search).toHaveValue('Second search')
  // With all of it selected, typing starts over.
  await press('Select search text')
  await page.keyboard.type('Replacement')
  await expect(search).toHaveValue('Replacement')
})

test('an input is a plain HTML one underneath', async ({ page }) => {
  await openStory(page, `${INPUT}--default`)
  await expect(page.getByRole('searchbox', { name: 'Search files' })).toHaveAttribute(
    'name',
    'search'
  )
  await expect(page.getByRole('textbox', { name: 'Disabled input' })).toBeDisabled()
  const plain = page.getByRole('textbox', { name: 'Plain input' })
  await plain.fill('Updated')
  await expect(plain).toHaveValue('Updated')
})
