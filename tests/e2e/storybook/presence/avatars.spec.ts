import { expect, test, type Page } from '@playwright/test'

import { openStory } from '#tests/helpers/storybook'

/** A room with more people than the bar has room for. This story does not click by itself. */
async function enterCrowd(page: Page) {
  await openStory(page, 'app-collaboration-presence-avatars--many-people')
  return (name: string | RegExp) => page.getByRole('button', { name })
}

test('an avatar has the number of its agents, and names them when pointed at', async ({ page }) => {
  const button = await enterCrowd(page)
  const ana = button('Follow Ana')
  await expect(ana).toContainText('2')
  await ana.hover()
  await expect(button('Follow Orbit')).toBeVisible()
  await expect(page.getByText('Thinking · Cover')).toBeVisible()
})

test('the people who do not fit are behind a number', async ({ page }) => {
  const button = await enterCrowd(page)
  await expect(button(/^Follow /)).toHaveCount(3)
  await button('2 more').click()
  for (const person of ['Fay', 'Dana (you)']) await expect(page.getByText(person)).toBeVisible()
})

test('one’s own avatar says the room is live, and is the way out', async ({ page }) => {
  const button = await enterCrowd(page)
  await expect(page.getByRole('img', { name: 'Connected' })).toBeVisible()
  await button('Dana (you)').click()
  await expect(button('Leave room')).toBeVisible()
})

test('the room list brings the agents within reach of the keyboard', async ({ page }) => {
  await openStory(page, 'app-collaboration-presence-avatars--room')
  await page.getByRole('button', { name: 'In this room' }).focus()
  await page.keyboard.press('Enter')
  const agent = page.getByRole('button', { name: 'Follow Orbit' })
  await expect(agent).toBeVisible()
  await agent.focus()
  await expect(agent).toBeFocused()
})

test('the frame around a followed view names the agent and whose it is', async ({ page }) => {
  await openStory(page, 'app-collaboration-follow-frame--following-their-agent')
  await expect(page.getByRole('status')).toHaveText(/Following Orbit \(Ana\)/)
  await expect(page.getByRole('button', { name: 'Stop following' })).toBeVisible()
})
