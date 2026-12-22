import { expect, test } from '@playwright/test'

import { openStory } from '#tests/helpers/storybook'

const MARKERS = 'app-collaboration-page-presence-markers'

test('a crowded page names everyone, and counts those it has no room to draw', async ({ page }) => {
  await openStory(page, `${MARKERS}--more-than-fit`)
  const crowd = page.getByRole('img', { name: 'Ana, Orbit, Ben, Pixel, Fern' })
  await expect(crowd).toBeVisible()
  await expect(crowd.getByText('+2')).toBeVisible()
})

test('a page with nobody on it has only its name', async ({ page }) => {
  await openStory(page, `${MARKERS}--nobody`)
  await expect(page.getByText('Checkout')).toBeVisible()
  await expect(page.getByRole('img')).toHaveCount(0)
})

test('the chat says which page an agent is on, and leads there', async ({ page }) => {
  await openStory(page, 'app-chat-run-location--on-another-page')
  await expect(page.getByRole('status')).toHaveText(/Fern is busy on “Checkout”/)
  await expect(page.getByRole('button', { name: 'Go to page' })).toBeVisible()
})
