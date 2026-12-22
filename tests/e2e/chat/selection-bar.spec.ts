import type { Page } from '@playwright/test'

import { expect, test } from '#tests/helpers/chat/fixture'

/** What is done most with a screen, offered right under it in the docked editor. */

async function addScreen(page: Page): Promise<string> {
  return page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Store not available')
    const screen = store.graph.createNode('FRAME', store.state.currentPageId, {
      name: 'Pricing',
      width: 960,
      height: 600,
      fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }]
    })
    store.graph.createNode('TEXT', screen.id, {
      name: 'Name',
      text: 'John Doe',
      x: 40,
      y: 40,
      width: 200,
      height: 24
    })
    store.select([screen.id])
    store.revealNodes([screen.id])
    return screen.id
  })
}

const pageFrames = (page: Page) =>
  page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Store not available')
    return store.graph
      .getChildren(store.state.currentPageId)
      .map(({ name, width }) => ({ name, width }))
  })

test('a screen offers its request, its versions, a review and a comment', async ({
  configuredChat: { page }
}) => {
  await addScreen(page)
  const bar = page.getByTestId('selection-bar')
  await expect(bar).toBeVisible()
  await expect(bar.getByRole('button')).toHaveText([
    'What should change in “Pricing”?',
    // The microphone
    '',
    '3 versions',
    'States',
    'Phone',
    'Examples',
    'Review',
    'Comment'
  ])
  await bar.getByRole('button', { name: 'What should change' }).click()
  await expect(page.locator('[data-slot="selection-prompt"]')).toBeVisible()
  await expect(bar).toHaveCount(0)
})

test('the phone version is made once, and is not offered on itself', async ({
  configuredChat: { page }
}) => {
  const id = await addScreen(page)
  const phone = page
    .getByTestId('selection-bar')
    .getByRole('button', { name: 'Phone', exact: true })
  await phone.click()
  await expect.poll(() => pageFrames(page)).toContainEqual({ name: 'Phone', width: 390 })
  await expect(phone).toHaveCount(0)
  await page.evaluate((screen) => {
    const store = window.kalka?.getStore?.()
    store?.select([screen])
    store?.revealNodes([screen])
  }, id)
  await expect(page.getByTestId('selection-bar')).toBeVisible()
  await expect(phone).toHaveCount(0)
})

test('examples fill the screen from its menu', async ({ configuredChat: { page } }) => {
  await addScreen(page)
  await page.getByTestId('selection-bar').getByRole('button', { name: 'Examples' }).click()
  await page.getByRole('menuitem', { name: 'Realistic examples' }).click()
  await expect(
    page.getByTestId('editor-root').getByText('Filled 1 layers with examples')
  ).toBeVisible()
})

test('one state chosen from the bar is written alone beside the screen', async ({
  configuredChat: { page }
}) => {
  await page.route('https://openrouter.ai/**', (route) => route.abort())
  await addScreen(page)
  await page.getByTestId('selection-bar').getByRole('button', { name: 'States' }).click()
  await page.getByRole('menuitem', { name: 'Loading' }).click()
  await expect.poll(async () => (await pageFrames(page)).length).toBe(2)
  const made = (await pageFrames(page)).find(({ name }) => name !== 'Pricing')
  expect(made?.name).toContain('Loading')
  expect(made?.width).toBe(960)
})

test('the microphone of the bar opens the request and listens at once', async ({
  configuredChat: { page }
}) => {
  // Chromium without a window has no recognizer to start; this one hears nothing.
  await page.evaluate(() => {
    const nothing = () => undefined
    class SilentRecognition extends EventTarget {
      start = nothing
      stop = nothing
      abort = nothing
    }
    Object.defineProperty(window, 'SpeechRecognition', { value: SilentRecognition })
  })
  await addScreen(page)
  const bar = page.getByTestId('selection-bar')
  await bar.getByRole('button', { name: 'Dictate' }).click()
  const field = page.locator('[data-slot="selection-prompt"]')
  await expect(field).toBeVisible()
  await expect(field.getByRole('button', { name: 'Stop dictation' })).toBeVisible()
})
