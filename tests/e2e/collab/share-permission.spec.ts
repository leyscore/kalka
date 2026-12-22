import { expect, test } from '@playwright/test'

import { collaborationErrors, createPeer, share, startRelay } from '#tests/helpers/collab/room'
import { openEditor } from '#tests/helpers/editor/session'

test('the share panel says who can edit before and after a live link is shared', async ({
  browser
}) => {
  const relay = await startRelay()
  const peer = await createPeer(browser, 'Host', relay.url)
  try {
    const popover = peer.page.getByTestId('collab-popover')
    await peer.page.getByTestId('collab-share-button').click()
    await expect(popover.getByTestId('collab-share-file')).toBeVisible()
    await expect(popover.getByTestId('collab-share-permission')).toHaveAttribute(
      'data-permission',
      'edit'
    )
    await peer.page.keyboard.press('Escape')

    await share(peer)
    await peer.page.getByTestId('collab-share-button').click()
    await expect(popover.getByTestId('collab-room-link')).toBeVisible()
    await expect(popover.getByTestId('collab-share-permission')).toHaveAttribute(
      'data-permission',
      'edit'
    )
    expect(collaborationErrors(peer)).toEqual([])
  } finally {
    await peer.context.close()
    await relay.close()
  }
})

test('the name others will see is changed in the share panel', async ({ page }) => {
  await openEditor(page)
  const popover = page.getByTestId('collab-popover')
  await page.getByTestId('collab-share-button').click()
  await popover.getByTestId('collab-change-name').click()
  const field = popover.getByTestId('collab-name-input')
  await expect(field).toBeFocused()
  await field.fill('Ada')
  await field.press('Enter')
  await expect(popover).toContainText('Others will see you as Ada')
})

test('Share in the preview goes back to the file with the panel open', async ({ page }) => {
  await openEditor(page)
  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Store not available')
    store.graph.createNode('FRAME', store.state.currentPageId, { width: 320, height: 480 })
    store.startPlay()
  })
  await page.locator('[data-property="preview-share"]').click()
  await expect(page.locator('[data-property="preview-share"]')).toBeHidden()
  await expect(page.getByTestId('collab-popover')).toBeVisible()
})
