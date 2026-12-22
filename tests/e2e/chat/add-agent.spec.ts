import type { Page } from '@playwright/test'

import { expect, test } from '#tests/helpers/chat/fixture'

/** An agent is added with its task, its model and its rights, and starts beside the others. */

/** What the added agents ask of the provider, which leaves them at work: it never answers. */
async function heldRequests(page: Page): Promise<string[]> {
  const asked: string[] = []
  await page.route(/openrouter\.ai\/api\/v1\/(chat|responses)/, (route) => {
    asked.push(route.request().postData() ?? '')
  })
  return asked
}

test('an agent added starts its task in a conversation of its own', async ({
  configuredChat: chat
}) => {
  const { page } = chat
  const asked = await heldRequests(page)
  await page.getByTestId('chat-add-agent').click()
  const panel = page.getByTestId('add-agent')
  const start = panel.getByTestId('add-agent-start')
  const task = panel.getByTestId('add-agent-task')
  await expect(task).toBeFocused()
  await expect(start).toBeDisabled()

  await task.fill('Draw the legal notice page')
  await panel.getByRole('combobox', { name: 'Internet access' }).click()
  await page.getByRole('option', { name: 'Blocked', exact: true }).click()
  await task.press('Enter')

  await expect(panel).toBeHidden()
  const team = page.locator('[data-slot="agent-tabs"]').getByRole('tab')
  await expect(team).toHaveCount(2)
  await expect(team.first()).toContainText('Pebble')
  await expect(team.last()).toHaveAttribute('aria-selected', 'true')
  await expect(team.last()).toContainText('Working')
  await expect(team.last()).toContainText('Draw the legal notice page')
  await expect(chat.userMessage()).toContainText('Draw the legal notice page')
  await expect.poll(() => asked.join('\n')).toContain('Draw the legal notice page')

  // The main chat keeps its rights: what was chosen is this agent's own.
  await expect(page.getByTestId('chat-options-trigger')).toHaveAttribute('data-restricted', 'false')
})

test('a document full of agents says so instead of adding one', async ({
  configuredChat: { page }
}) => {
  await heldRequests(page)
  const add = page.getByTestId('chat-add-agent')
  const panel = page.getByTestId('add-agent')
  for (const task of ['The pricing page', 'The contact page']) {
    await add.click()
    await panel.getByTestId('add-agent-task').fill(task)
    await panel.getByTestId('add-agent-start').click()
    await expect(panel).toBeHidden()
  }
  await expect(page.locator('[data-slot="agent-tabs"]').getByRole('tab')).toHaveCount(3)
  await add.click()
  await expect(panel.getByRole('status')).toContainText('keeps up to 3 agents')
  await panel.getByTestId('add-agent-task').fill('The blog')
  await expect(panel.getByTestId('add-agent-start')).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
})

test('an agent whose reply fails says why, and starts over on request', async ({
  configuredChat: chat
}) => {
  const { page } = chat
  await page.route(/openrouter\.ai\/api\/v1\/(chat|responses)/, (route) =>
    route.fulfill({ status: 402, json: { error: { code: 402, message: 'Payment required' } } })
  )
  await page.getByTestId('chat-add-agent').click()
  await page.getByTestId('add-agent-task').fill('Draw the legal notice page')
  await page.getByTestId('add-agent-start').click()

  const reason = page.getByTestId('teammate-failure')
  await expect(reason).toContainText('out of credit')
  const added = page.locator('[data-slot="agent-tabs"]').getByRole('tab').last()
  await expect(added).toContainText('Stopped')
  await expect(chat.toast).toHaveCount(0)

  const asked = await heldRequests(page)
  await reason.getByRole('button', { name: 'Retry' }).click()
  await expect(added).toContainText('Working')
  await expect(reason).toBeHidden()
  await expect.poll(() => asked.join('\n')).toContain('Draw the legal notice page')
})
