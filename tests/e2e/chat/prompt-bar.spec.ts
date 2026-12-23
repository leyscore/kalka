import type { Page } from '@playwright/test'

import { expect, test } from '#tests/helpers/chat/fixture'

/**
 * The agent asked on the canvas: / opens a field under the selection that sends without leaving
 * the canvas, and a design started from scratch opens on a field that asks what to make.
 */

async function selectCard(page: Page): Promise<void> {
  await page.evaluate(() => {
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
  })
}

/** Back to the layers, with focus on the canvas rather than a field. */
async function showLayers(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const path = '/src/app/shell/left-panel/use.ts'
    const module = await import(path)
    module.useLeftPanel().show('file')
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  })
}

test('/ opens a field under the selection that asks the agent without opening the chat', async ({
  configuredChat: chat
}) => {
  const page = chat.page
  await selectCard(page)
  await showLayers(page)
  await page.keyboard.press('/')

  const prompt = page.locator('[data-slot="selection-prompt"]')
  await expect(prompt).toBeVisible()
  const field = prompt.locator('[data-slot="prompt-bar-input"]')
  await expect(field).toBeFocused()
  await expect(prompt.locator('[data-slot="selection-prompt-chip"]')).toHaveText('Pricing card')
  await prompt.screenshot({ path: test.info().outputPath('selection-prompt.png') })

  await field.fill('make the title warmer')
  await field.press('Enter')

  await expect(prompt).toHaveCount(0)
  await expect
    .poll(() => page.locator('html').getAttribute('data-last-chat-request'))
    .toContain('make the title warmer')
  await expect
    .poll(() => page.locator('html').getAttribute('data-last-chat-request'))
    .toContain('Pricing card')
  await expect(page.getByTestId('agent-panel')).toBeHidden()
})

test('Escape closes the field, and changing the selection closes it too', async ({
  configuredChat: chat
}) => {
  const page = chat.page
  await selectCard(page)
  await showLayers(page)
  await page.keyboard.press('/')
  const prompt = page.locator('[data-slot="selection-prompt"]')
  await expect(prompt).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(prompt).toHaveCount(0)

  await page.keyboard.press('/')
  await expect(prompt).toBeVisible()
  await page.evaluate(() => window.kalka?.getStore?.()?.clearSelection())
  await expect(prompt).toHaveCount(0)
})

test('Continue in the chat carries the draft and the layer to the conversation', async ({
  configuredChat: chat
}) => {
  const page = chat.page
  await selectCard(page)
  await showLayers(page)
  await page.keyboard.press('/')
  const prompt = page.locator('[data-slot="selection-prompt"]')
  await prompt.locator('[data-slot="prompt-bar-input"]').fill('three pricing tiers')
  await prompt.locator('[data-prompt-bar="open-chat"]').click()

  await expect(chat.input).toBeVisible()
  await expect(chat.input).toHaveValue('three pricing tiers')
  await expect(page.locator('[data-slot="chat-context-chip"]')).toContainText('Pricing card')
})

test('a design started from scratch opens on a field that asks what to make', async ({
  configuredChat: chat
}) => {
  const page = chat.page
  await showLayers(page)
  await page.getByTestId('tabbar-new').click()

  const start = page.locator('[data-slot="new-document-prompt"]')
  await expect(start).toBeVisible()
  const field = start.locator('[data-slot="prompt-bar-input"]')
  await expect(field).toBeFocused()
  await page.screenshot({ path: test.info().outputPath('new-document-prompt.png') })

  await field.fill('A pricing page')
  await field.press('Enter')
  await expect(start).toHaveCount(0)
  await expect(chat.userMessage()).toContainText('A pricing page')
})

test('layers and pieces of a page pasted in a new design go to the canvas, and words to the field', async ({
  configuredChat: chat
}) => {
  const page = chat.page
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  const start = page.locator('[data-slot="new-document-prompt"]')
  const field = start.locator('[data-slot="prompt-bar-input"]')
  const names = () =>
    page.evaluate(() => {
      const store = window.kalka?.getStore?.()
      const layers = store?.graph.getChildren(store.state.currentPageId) ?? []
      return layers.map(({ name }) => name)
    })
  const newDesign = async () => {
    await page.getByTestId('tabbar-new').click()
    await expect(field).toBeFocused()
  }
  const copy = (formats: Record<string, string>) =>
    page.evaluate(async (texts) => {
      const blobs = Object.entries(texts).map(([type, text]) => [type, new Blob([text], { type })])
      await navigator.clipboard.write([new ClipboardItem(Object.fromEntries(blobs))])
    }, formats)

  await selectCard(page)
  await showLayers(page)
  await copy({ 'text/plain': 'nothing copied yet' })
  await page.keyboard.press('ControlOrMeta+c')
  await expect
    .poll(() => page.evaluate(async () => (await navigator.clipboard.read())[0].types))
    .toContain('text/html')
  await newDesign()
  await page.keyboard.press('ControlOrMeta+v')
  await expect.poll(names).toEqual(['Pricing card'])
  await expect(start).toHaveCount(0)

  await copy({
    'text/html': '<section style="padding:16px;background:#2f5bea"><h1>Hello</h1></section>',
    'text/plain': 'Hello'
  })
  await newDesign()
  await page.keyboard.press('ControlOrMeta+v')
  await expect.poll(async () => (await names()).length).toBe(1)

  await copy({ 'text/html': '<p><b>A pricing page</b></p>', 'text/plain': 'A pricing page' })
  await newDesign()
  await page.keyboard.press('ControlOrMeta+v')
  await expect(field).toHaveValue('A pricing page')

  // What is typed is never lost to a paste.
  await copy({ 'text/plain': '<div style="width:80px;height:40px">Hi</div>' })
  await page.keyboard.press('ControlOrMeta+v')
  await expect(field).toHaveValue(/^A pricing page<div/)
  expect(await names()).toEqual([])
})

test('the empty canvas choice puts the field away for that document', async ({
  configuredChat: chat
}) => {
  const page = chat.page
  await page.getByTestId('tabbar-new').click()
  const start = page.locator('[data-slot="new-document-prompt"]')
  await expect(start).toBeVisible()
  await start.locator('[data-slot="new-document-prompt-blank"]').click()
  await expect(start).toHaveCount(0)
})

test('the field waits for the first-run tour to end, whose card sits where its buttons are', async ({
  configuredChat: chat
}) => {
  const page = chat.page
  await page.evaluate(async () => {
    const path = '/src/app/onboarding/tour.ts'
    const tour = await import(path)
    tour.startTour()
  })
  await page.getByTestId('tabbar-new').click()
  const tour = page.getByTestId('editor-tour')
  await expect(tour).toBeVisible()
  const start = page.locator('[data-slot="new-document-prompt"]')
  await expect(start).toHaveCount(0)

  await tour.getByRole('button', { name: 'Skip tour' }).click()
  await expect(start).toBeVisible()
  await start.locator('[data-slot="new-document-prompt-blank"]').click()
  await expect(start).toHaveCount(0)
})
