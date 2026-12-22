import type { Page } from '@playwright/test'

import { expect, test } from '#tests/helpers/chat/fixture'

/**
 * The full-screen canvas: the agents' faces with their conversation above them, the field that
 * takes the tools' place, and cards that only show while they are used.
 */

test.beforeEach(async ({ configuredChat: { page } }) => {
  await page.getByTestId('left-panel-layers-tab').click()
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  })
  await page.keyboard.press('ControlOrMeta+Shift+Backslash')
  await expect(page.getByTestId('editor-islands')).toBeVisible()
})

async function addScreen(page: Page): Promise<void> {
  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Store not available')
    const node = store.graph.createNode('FRAME', store.state.currentPageId, {
      name: 'Pricing',
      x: 40,
      y: 40,
      width: 320,
      height: 200
    })
    store.select([node.id])
  })
}

const face = (page: Page, name: string) =>
  page.locator(`[data-slot="agent-face"][data-agent="${name}"]`)

test('a face opens its conversation over the canvas and closes it again', async ({ page }) => {
  const card = page.getByTestId('island-chat')
  await expect(card).toBeHidden()

  await face(page, 'Pebble').click()
  await expect(card).toBeVisible()
  await expect(face(page, 'Pebble')).toHaveAttribute('aria-pressed', 'true')
  // The conversation and a panel take turns beside the rail.
  await page.getByTestId('left-panel-layers-tab').click()
  await expect(card).toBeHidden()
  await expect(page.getByTestId('island-left')).toBeVisible()
  await page.getByTestId('left-panel-layers-tab').click()
  await expect(page.getByTestId('island-left')).toHaveCount(0)

  await page.getByTestId('properties-tab-ai').click()
  await expect(card).toBeVisible()
  await page.getByTestId('chat-card-close').click()
  await expect(card).toBeHidden()
  await page.getByTestId('properties-tab-ai').click()
  await expect(card).toBeVisible()
})

test('an agent is added from the corner of the canvas', async ({ page }) => {
  await page.getByTestId('agent-faces-add').click()
  const task = page.getByTestId('add-agent').getByTestId('add-agent-task')
  await expect(task).toBeFocused()
  await task.fill('The pricing page')
  await task.press('Enter')
  await expect(page.getByTestId('island-chat')).toContainText('The pricing page')
})

test('asking takes the place of the tools, sends without opening the chat, and gives them back', async ({
  page
}) => {
  await page.getByTestId('toolbar-ask-ai').click()
  const prompt = page.locator('[data-slot="canvas-prompt"]')
  const field = prompt.getByTestId('chat-input')
  await expect(field).toBeFocused()
  await expect(page.getByTestId('toolbar')).toHaveCount(0)

  // What is typed waits for the next time.
  await field.fill('A pricing page')
  await field.press('Escape')
  await expect(prompt).toHaveCount(0)
  await page.getByTestId('toolbar-ask-ai').click()
  await expect(field).toHaveValue('A pricing page')

  await field.press('Enter')
  await expect(prompt).toHaveCount(0)
  await expect(page.getByTestId('toolbar')).toBeVisible()
  await expect(page.getByTestId('island-chat')).toBeHidden()
  await face(page, 'Pebble').click()
  await expect(page.getByTestId('chat-message-user')).toContainText('A pricing page')

  await page.getByTestId('toolbar-ask-ai').click()
  await expect(field).toHaveValue('')
})

test('an agent waiting on a permission is named, and asks inside its conversation', async ({
  page
}) => {
  const answer = page.evaluate(async () => {
    const path = '/src/app/ai/acp/permission.ts'
    const { requestPermissionFromUser } = await import(path)
    return requestPermissionFromUser({
      sessionId: 'session',
      toolCall: {
        toolCallId: 'call',
        kind: 'fetch',
        title: 'Fetch',
        rawInput: { url: 'stripe.com' }
      },
      options: [
        { optionId: 'once', name: 'Allow once', kind: 'allow_once' },
        { optionId: 'no', name: 'Reject', kind: 'reject_once' }
      ]
    })
  })
  await page.getByText('Pebble is waiting for you').click()
  const card = page.getByTestId('acp-permission-card')
  await expect(card).toContainText('stripe.com')
  await card.getByRole('button', { name: 'Allow once' }).click()
  await expect(card).toHaveCount(0)
  expect(await answer).toEqual({ outcome: { outcome: 'selected', optionId: 'once' } })
})

test('a selected screen gets its properties and a bar to ask, compare and comment', async ({
  page
}) => {
  await addScreen(page)
  await expect(page.getByTestId('island-properties')).toBeVisible()
  const bar = page.getByTestId('selection-bar')
  await expect(bar).toBeVisible()
  await bar.getByRole('button', { name: 'What should change in' }).click()
  await expect(page.locator('[data-slot="selection-prompt"]')).toBeVisible()
  await expect(bar).toHaveCount(0)
})

test('the bar at the top leaves the full-screen canvas', async ({ page }) => {
  await page.getByTestId('islands-leave').click()
  await expect(page.getByTestId('editor-islands')).toHaveCount(0)
  await expect(page.getByTestId('layers-panel')).toBeVisible()
})
