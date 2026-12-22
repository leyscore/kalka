import type { Page } from '@playwright/test'

import { expect, test } from '#tests/helpers/chat/fixture'

/**
 * Automations of a document: set up once, they hand a frame to the agent when it is marked
 * ready, with drafts asked for beside it and the frame itself left alone.
 */

async function makeFrame(page: Page): Promise<string> {
  return page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Store not available')
    const frame = store.graph.createNode('FRAME', store.state.currentPageId, {
      name: 'Launch banner',
      x: 40,
      y: 40,
      width: 600,
      height: 320
    })
    store.select([frame.id])
    return frame.id
  })
}

/** Opens the canvas menu over the frame, as a right click inside it does. */
async function openMenu(page: Page): Promise<void> {
  const view = await page.evaluate(() => {
    const state = window.kalka?.getStore?.()?.state
    return state ? { panX: state.panX, panY: state.panY, zoom: state.zoom } : null
  })
  if (!view) throw new Error('No editor')
  const box = await page.getByTestId('canvas-area').boundingBox()
  if (!box) throw new Error('No canvas')
  await page.mouse.click(box.x + 200 * view.zoom + view.panX, box.y + 160 * view.zoom + view.panY, {
    button: 'right'
  })
}

test('marking a frame ready runs the automations that are on', async ({ configuredChat: chat }) => {
  const page = chat.page
  const frame = await makeFrame(page)

  await page.evaluate((id) => window.kalka?.getStore?.()?.select([id]), frame)
  await openMenu(page)
  await page.getByTestId('context-with-ai').click()
  await page.getByTestId('context-frame-automations').click()

  const dialog = page.getByTestId('frame-automations-dialog')
  await dialog.locator('[data-slot="automation-ad-sizes"]').getByRole('switch').click()
  await dialog.locator('[data-slot="automation-translate"]').getByRole('switch').click()
  await dialog
    .locator('[data-slot="automation-translate"]')
    .getByRole('button', { name: 'Spanish' })
    .click()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()

  await openMenu(page)
  await page.getByTestId('context-for-dev').click()
  await page.getByTestId('context-frame-review').click()

  await expect(chat.userMessage()).toContainText('Launch banner')
  const request = () => page.locator('html').getAttribute('data-last-chat-request')
  await expect.poll(request).toContain('1080×1920')
  await expect.poll(request).toContain('Spanish')
  await expect.poll(request).toContain('Never change the ready frame itself')
})
