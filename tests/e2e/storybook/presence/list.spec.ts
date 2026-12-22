import { expect, test } from '@playwright/test'

import { openStory } from '#tests/helpers/storybook'

const LIST = 'app-collaboration-presence-list'

test('the room lists everyone, with what each agent is at', async ({ page }) => {
  const root = await openStory(page, `${LIST}--room`)
  const everyone = root.getByRole('list').first()
  for (const words of ['Dana (you)', 'Editing · Checkout', 'Thinking · Cover']) {
    await expect(everyone.getByText(words)).toBeVisible()
  }
  await expect(everyone.getByText('Idle', { exact: true })).toBeVisible()

  // Others can be followed, but not oneself; and only one's own agents have a name to change.
  const action = (name: string) => everyone.getByRole('button', { name })
  await expect(action('Follow Ana')).toBeVisible()
  await expect(action('Follow Dana')).toHaveCount(0)
  await expect(action('Rename Fern')).toHaveCount(1)
  await expect(action('Rename Orbit')).toHaveCount(0)
})

test('Escape leaves the name of an agent as it was', async ({ page }) => {
  const root = await openStory(page, `${LIST}--room`)
  await root.getByRole('button', { name: 'Rename Fern' }).click()
  const name = root.getByRole('textbox', { name: 'Agent name' })
  await expect(name).toBeFocused()
  await name.press('Escape')
  await expect(name).toHaveCount(0)
  await expect(root.getByRole('button', { name: 'Rename Fern' })).toBeVisible()
})

test('the agent followed is the one to stop following', async ({ page }) => {
  const root = await openStory(page, `${LIST}--following-an-agent`)
  await expect(root.getByRole('button', { name: 'Stop following Orbit' })).toBeVisible()
  await expect(root.getByRole('button', { name: 'Follow Fern' })).toBeVisible()
})
