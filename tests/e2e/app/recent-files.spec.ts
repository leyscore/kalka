import { expect, test } from '@playwright/test'

import { OpenDocuments } from '#tests/helpers/editor/documents'

test('Home fits a phone and leaves its keyboard down', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?recent-files')

  const search = page
    .getByRole('searchbox', { name: 'Search files…' })
    .or(page.getByPlaceholder('Search files…'))
  await expect(search).toBeVisible()
  await expect(search).not.toBeFocused()
  for (const start of ['home-open-file', 'home-new-document'])
    await expect(page.getByTestId(start)).toBeInViewport({ ratio: 1 })
  const { home } = new OpenDocuments(page)
  expect(await home.evaluate((area) => area.scrollWidth - area.clientWidth)).toBe(0)
})

test('someone without files starts from Home and finds it again beside their documents', async ({
  page
}) => {
  await page.goto('/?recent-files')
  const documents = new OpenDocuments(page)
  await expect(documents.home).toContainText('You haven’t opened a file yet')
  await expect(page.getByRole('button', { name: 'Dashboard' })).toHaveAttribute(
    'aria-current',
    'page'
  )
  await expect(documents.all).toHaveCount(0)

  await page.getByTestId('home-new-document').click()
  await expect(documents.home).toBeHidden()
  await expect(documents.all).toHaveCount(1)
  await expect(documents.front).toContainText('Untitled')

  // The plus starts another one straight away.
  await documents.startNew()
  await expect(documents.home).toBeHidden()

  await documents.goHome()
  await expect(documents.all).toHaveCount(2)
  await expect(documents.front).toHaveCount(0)

  await documents.all.first().click()
  await expect(documents.home).toBeHidden()
  await documents.close()
  await expect(documents.all).toHaveCount(1)
})
