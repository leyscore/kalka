import type { Page } from '@playwright/test'

import { expect, test } from '#tests/helpers/chat/fixture'
import { transportsIn } from '#tests/helpers/chat/in-page'

/** The main chat makes the versions it is asked for, as `writeVersions` says. */
async function injectVersionWriter(page: Page, fill = true, wait = 0): Promise<void> {
  const transports = await transportsIn(page)
  await transports.evaluate((play, how) => play.writeVersions(how), { fill, wait })
}

test('three versions are written side by side and one is kept in a click', async ({
  configuredChat: chat
}) => {
  const { page } = chat
  // Named agents cannot reach their model here, so the main chat writes every version.
  await page.route('https://openrouter.ai/**', (route) => route.abort())
  await injectVersionWriter(page)

  await page.getByTestId('chat-versions-selector').click()
  await page.getByTestId('chat-versions-3').click()
  await expect(page.getByTestId('chat-versions-selector')).toContainText('3 versions')
  await chat.submit('A pricing page')

  const bar = page.locator('[data-slot="version-bar"][data-status="ready"]')
  await expect(bar).toBeVisible({ timeout: 20_000 })
  await expect(bar.locator('[data-slot="version-keep"]')).toHaveCount(3)
  // The pill goes back to one version for the next message.
  await expect(page.getByTestId('chat-versions-selector')).not.toContainText('3 versions')

  const names = await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) return []
    return store.graph
      .getChildren(store.state.currentPageId)
      .map((node) => [node.name, node.childIds.length] as const)
  })
  expect(names).toEqual([
    ['Version A (Classic)', 1],
    ['Version B (Bold)', 1],
    ['Version C (Minimal)', 1]
  ])

  await bar.getByRole('button', { name: 'Keep B' }).click()
  await expect(bar).toBeHidden()
  const pages = await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) return []
    return store.graph
      .getPages()
      .map((candidate) => [candidate.name, store.graph.getChildren(candidate.id).length] as const)
  })
  expect(pages).toContainEqual(['Set-aside versions', 2])

  await expect(page.locator('.select-text', { hasText: 'Version B (Bold) kept' })).toBeVisible()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(bar).toBeVisible()
})

test('versions the agent leaves empty are not offered to keep', async ({
  configuredChat: chat
}) => {
  const { page } = chat
  await page.route('https://openrouter.ai/**', (route) => route.abort())
  await injectVersionWriter(page, false)

  await page.getByTestId('chat-versions-selector').click()
  await page.getByTestId('chat-versions-3').click()
  await chat.submit('A pricing page')

  const bar = page.locator('[data-slot="version-bar"][data-status="ready"]')
  await expect(bar).toBeVisible({ timeout: 20_000 })
  await expect(bar.locator('[data-slot="version-empty"]')).toBeVisible()
  await expect(bar.locator('[data-slot="version-keep"]')).toHaveCount(0)
})

test('the request shows as written while the versions are made', async ({
  configuredChat: chat
}) => {
  const { page } = chat
  await page.route('https://openrouter.ai/**', (route) => route.abort())
  await injectVersionWriter(page, true, 3000)

  await page.getByTestId('chat-versions-selector').click()
  await page.getByTestId('chat-versions-3').click()
  await chat.submit('A pricing page')

  // While the agent works, its message reads as the person wrote it, never as the prompt it got.
  const panel = page.getByTestId('chat-panel')
  await expect(panel.getByText('A pricing page', { exact: true }).first()).toBeVisible()
  await expect(panel.getByText(/versions of this request side by side/)).toHaveCount(0)
  await expect(page.locator('[data-slot="version-bar"][data-status="working"]')).toBeVisible()
})
