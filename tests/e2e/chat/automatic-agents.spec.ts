import type { Page } from '@playwright/test'

import { expect, test } from '#tests/helpers/chat/fixture'

/**
 * Automatic agents: made once from the conversations or Home, they work in a conversation of
 * their own when asked or when a frame is marked ready.
 */

/** Answers every direct model request at once and keeps what each was sent. */
async function routeModel(page: Page): Promise<string[]> {
  const requests: string[] = []
  await page.route('https://openrouter.ai/api/v1/chat/completions', (route) => {
    requests.push(route.request().postData() ?? '')
    const chunk = (delta: object, finish: string | null) =>
      `data: ${JSON.stringify({
        id: 'agent-test',
        object: 'chat.completion.chunk',
        created: 0,
        model: 'test/model',
        choices: [{ index: 0, delta, finish_reason: finish }]
      })}\n\n`
    return route.fulfill({
      contentType: 'text/event-stream',
      body: `${chunk({ role: 'assistant', content: 'Drafts made.' }, null)}${chunk({}, 'stop')}data: [DONE]\n\n`
    })
  })
  return requests
}

async function makeFrame(page: Page): Promise<void> {
  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Store not available')
    const frame = store.graph.createNode('FRAME', store.state.currentPageId, {
      name: 'Pricing',
      x: 40,
      y: 40,
      width: 400,
      height: 300
    })
    store.select([frame.id])
  })
}

const card = (page: Page) => page.getByTestId('automatic-agent-card')
const agents = (page: Page) => page.locator('[data-slot="automatic-agents"]')

async function openList(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Conversation history', exact: true }).click()
}

test('an agent made from an example draws beside the frame when asked', async ({
  configuredChat: chat
}) => {
  const page = chat.page
  const requests = await routeModel(page)
  await makeFrame(page)
  await openList(page)
  await page.getByTestId('automatic-agent-add').click()
  await card(page).getByRole('button', { name: 'Translator' }).click()
  await expect(card(page).getByRole('textbox', { name: 'Name' })).toHaveValue('Translator')
  await card(page).getByRole('button', { name: 'Create the agent' }).click()
  await expect(card(page)).toBeHidden()

  await agents(page).getByRole('button', { name: 'Start Translator' }).click()
  const tab = page.locator('[data-slot="agent-tabs"] [data-agent="Translator"]')
  await expect(tab).toHaveAttribute('aria-pressed', 'true')
  await expect(chat.assistantMessage()).toContainText('Drafts made.')
  expect(requests[0]).toContain('You are Translator')
  expect(requests[0]).toContain('Never change a frame you did not make')
  expect(requests[0]).toContain('Pricing')
})

test('an agent can be changed and deleted, and never takes a name already used', async ({
  configuredChat: chat
}) => {
  const page = chat.page
  await openList(page)
  await agents(page)
    .getByRole('button', { name: /Hand over/ })
    .click()
  await card(page).getByRole('button', { name: 'Keeper' }).click()
  await card(page).getByRole('button', { name: 'Create the agent' }).click()

  await page.getByTestId('automatic-agent-add').click()
  await card(page).getByRole('textbox', { name: 'Name' }).fill('keeper')
  await card(page).getByRole('textbox', { name: 'What it does' }).fill('Look')
  await expect(card(page).getByRole('status')).toHaveText('Another agent has this name')
  await expect(card(page).getByRole('button', { name: 'Create the agent' })).toBeDisabled()
  await card(page).getByRole('button', { name: 'Cancel', exact: true }).last().click()

  const row = agents(page).getByRole('button', { name: 'Change Keeper' })
  await expect(row).toContainText('On request')
  await row.click()
  await card(page).getByRole('button', { name: 'Every morning' }).click()
  const web = card(page).getByRole('combobox', { name: 'Internet access' })
  await expect(web).toHaveText('As in the chat')
  await web.click()
  await page.getByRole('option', { name: 'Blocked' }).click()
  const model = card(page).getByRole('combobox', { name: 'Model' })
  await expect(model).toHaveText('As in Settings')
  await model.click()
  await page.getByRole('option').last().click()
  const picked = await model.innerText()
  expect(picked).not.toBe('As in Settings')
  await card(page).getByRole('button', { name: 'Save' }).click()
  await expect(row).toContainText('Every morning')

  await page.reload()
  await chat.chatTab.click()
  await openList(page)
  await row.click()
  await expect(web).toHaveText('Blocked')
  await expect(model).toHaveText(picked)
  await page.getByTestId('automatic-agent-remove').click()
  await expect(row).toHaveCount(0)
})

test('Home offers to make one, then shows its face', async ({ configuredChat: chat }) => {
  const page = chat.page
  await page.getByTestId('tabbar-home').click()
  const home = page.getByTestId('home-agents')
  await home.getByRole('button', { name: 'New agent' }).click()
  await card(page).getByRole('button', { name: 'Reviewer' }).click()
  await card(page).getByRole('button', { name: 'Create the agent' }).click()
  await expect(home.getByRole('button', { name: 'Change Reviewer' })).toBeVisible()
})
