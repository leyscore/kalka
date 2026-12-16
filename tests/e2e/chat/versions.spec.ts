import type { Page } from '@playwright/test'

import { expect, test } from '#tests/helpers/chat/fixture'

/**
 * A main chat that writes what it is asked: for each version named in the request it fills the
 * version's frame with a heading, as an agent's write_html would.
 */
async function injectVersionWriter(page: Page): Promise<void> {
  await page.evaluate(() => {
    const api = window.kalka
    const setChatTransport = api?.setChatTransport
    if (!setChatTransport || !api.getStore) throw new Error('Transport override not available')
    const getStore = api.getStore
    let counter = 0
    setChatTransport(() => ({
      async sendMessages({
        messages
      }: {
        messages: Array<{ role: string; parts: Array<{ type: string; text?: string }> }>
      }) {
        const lastUser = [...messages].reverse().find((message) => message.role === 'user')
        const text = lastUser?.parts.find((part) => part.type === 'text')?.text ?? ''
        const mine = text.split('Other agents are making')[0] ?? ''
        const store = getStore()
        for (const match of mine.matchAll(/^- "([^"]+)" \(frame ([^),\s]+)/gm)) {
          const [, label, frameId] = match
          if (!frameId) continue
          store.graph.createNode('TEXT', frameId, {
            name: 'Heading',
            text: `${label} heading`,
            width: 400,
            height: 40
          })
        }
        store.requestRender()
        const messageId = `version-${++counter}`
        return new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'start', messageId })
            controller.enqueue({ type: 'text-start', id: 't' })
            controller.enqueue({ type: 'text-delta', id: 't', delta: 'Written.' })
            controller.enqueue({ type: 'text-end', id: 't' })
            controller.enqueue({ type: 'finish', finishReason: 'stop' })
            controller.close()
          }
        })
      },
      async reconnectToStream() {
        return null
      }
    }))
  })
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

  const done = page.locator('[data-slot="version-done"]')
  await expect(done).toContainText('Version B (Bold) kept')
  await done.locator('[data-slot="version-undo"]').click()
  await expect(done).toBeHidden()
  await expect(bar).toBeVisible()
})
