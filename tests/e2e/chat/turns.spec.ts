import type { Page } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'
import { AgentCanvas } from '#tests/helpers/chat/agent-canvas'
import { expect, test } from '#tests/helpers/chat/fixture'
import { agentsIn } from '#tests/helpers/chat/in-page'

/** How many of the agent's cards the document has. */
async function cards(page: Page): Promise<number> {
  const store = await new AgentCanvas(page).store()
  return store.evaluate(({ graph }) => {
    let found = 0
    graph.forEachNode((layer) => {
      if (layer.name === 'Card') found++
    })
    return found
  })
}

/** Whether a reply saved on this computer remembers edits that were undone. */
function undoneIsSaved(page: Page): Promise<boolean> {
  return page.evaluate(async () => {
    const path = '/src/app/ai/chat/history/idb.ts'
    const { createConversationStore } = await import(path)
    const store = createConversationStore()
    const [latest] = await store.list(undefined)
    const saved = JSON.stringify(latest && (await store.read(latest.id)))
    return /"undone":\["/.test(saved ?? '')
  })
}

test('a reply taken back is marked for the person, told to the model, and saved so', async ({
  configuredChat: chat,
  page
}) => {
  const canvas = new CanvasHelper(page)
  const agents = await agentsIn(page)
  await agents.evaluate((agent) => agent.drawCards())
  await chat.submit('Add a card')
  const reply = chat.messages('assistant').first()
  await expect(reply).toContainText('Done')
  expect(await cards(page)).toBe(1)

  const content = reply.locator('[data-slot="chat-reply-content"]')
  const revert = reply.getByTestId('chat-revert-turn')
  await revert.click()
  expect(await cards(page)).toBe(0)
  await expect(content).toHaveAttribute('data-reverted', 'true')
  await reply.getByTestId('chat-restore-turn').click()
  expect(await cards(page)).toBe(1)
  await expect(content).toHaveAttribute('data-reverted', 'false')
  await revert.click()
  expect(await cards(page)).toBe(0)

  await chat.submit('Try something else')
  await expect(chat.messages('assistant')).toHaveCount(2)
  await expect(chat.assistantMessage()).toContainText('Done')
  await expect(page.locator('html')).toHaveAttribute('data-last-model-request', /- render \(/)
  await expect(chat.userMessage()).toHaveText('Try something else')
  // The new card took the way back to the first one, which now only says it was undone.
  const undone = reply.locator('[data-slot="chat-turn-reverted"]')
  await expect(undone).toBeVisible()
  canvas.assertNoErrors()

  await expect.poll(() => undoneIsSaved(page)).toBe(true)
  await chat.reloadToHistory()
  await chat.conversation('Add a card').click()
  await expect(undone).toBeVisible()
})
