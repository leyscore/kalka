import type { Page } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'
import { expect, test } from '#tests/helpers/chat/fixture'

/**
 * The document's own agent and the canvas: the context menu asks it about the selection, and a comment that
 * mentions @agent is sent to it, with its answer landing in the thread.
 */

async function selectCard(page: Page): Promise<string> {
  return page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Store not available')
    const node = store.graph.createNode('FRAME', store.state.currentPageId, {
      name: 'Pricing card',
      x: 40,
      y: 40,
      width: 320,
      height: 200
    })
    store.select([node.id])
    return node.id
  })
}

test('the context menu asks the agent with a field under the selection', async ({
  configuredChat: chat
}) => {
  await selectCard(chat.page)
  const view = await chat.page.evaluate(() => {
    const state = window.kalka?.getStore?.()?.state
    return state ? { panX: state.panX, panY: state.panY, zoom: state.zoom } : null
  })
  if (!view) throw new Error('No editor')
  const box = await chat.page.getByTestId('canvas-element').boundingBox()
  if (!box) throw new Error('No canvas')
  await chat.page.mouse.click(
    box.x + 120 * view.zoom + view.panX,
    box.y + 100 * view.zoom + view.panY,
    { button: 'right' }
  )
  await chat.page.getByTestId('context-ask-agent').click()

  const prompt = chat.page.locator('[data-slot="selection-prompt"]')
  await expect(prompt.locator('[data-slot="prompt-bar-input"]')).toBeFocused()
  await expect(prompt.locator('[data-slot="selection-prompt-chip"]')).toHaveText('Pricing card')
})

test('a comment mentioning @agent is sent to it, and its answer lands in the thread', async ({
  configuredChat: chat
}) => {
  const page = chat.page
  await selectCard(page)
  await page.evaluate(() => window.kalka?.getStore?.()?.clearSelection())
  const view = await page.evaluate(() => {
    const state = window.kalka?.getStore?.()?.state
    return state ? { panX: state.panX, panY: state.panY, zoom: state.zoom } : null
  })
  if (!view) throw new Error('No editor')

  await page.locator('[data-slot="comment-tool"]').click()
  await new CanvasHelper(page).click(120 * view.zoom + view.panX, 100 * view.zoom + view.panY)
  const thread = page.locator('[data-slot="comment-thread"]')
  await thread.getByRole('textbox').fill('@agent make the title warmer')
  await thread.getByRole('textbox').press('ControlOrMeta+Enter')

  // The agent's conversation shows the request as written; the model gets where and how to answer.
  await expect(chat.userMessage()).toContainText('make the title warmer')
  await expect
    .poll(() => page.locator('html').getAttribute('data-last-chat-request'))
    .toContain('reply_to_comment')

  const pin = page.locator('[data-slot="comment-pin"]')
  await expect(pin).toHaveAttribute('data-state', 'answered')
  // The thread is still open from posting, and shows the answer.
  await expect(thread.locator('[data-author="agent"]')).toContainText('mock response')
})
