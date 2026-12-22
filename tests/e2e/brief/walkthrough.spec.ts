import type { Page } from '@playwright/test'

import { expect, test } from '#tests/helpers/chat/fixture'
import { pickMoreTool } from '#tests/helpers/editor/more-tools'

/**
 * A walkthrough brief: the person talks while clicking layers, each thing said is kept with the
 * layers shown, and the reviewed brief reaches the agent moment by moment. The microphone is
 * Chromium's fake one; a test transcriber stands in for the speech model.
 */
test.use({
  launchOptions: {
    args: [
      '--enable-unsafe-swiftshader',
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream'
    ]
  },
  permissions: ['microphone']
})

const SAID = ['Make this title much bigger', 'And this button should be green']

async function makeFrames(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Store not available')
    const page = store.state.currentPageId
    const title = store.graph.createNode('FRAME', page, {
      name: 'Hero title',
      x: 40,
      y: 40,
      width: 320,
      height: 120
    })
    const button = store.graph.createNode('FRAME', page, {
      name: 'Buy button',
      x: 40,
      y: 200,
      width: 200,
      height: 60
    })
    store.select([title.id])
    return [title.id, button.id]
  })
}

/** Each recorded clip is transcribed as the next sentence said. */
async function transcribeInOrder(page: Page): Promise<void> {
  await page.evaluate(async (said) => {
    const preparePath = '/src/app/ai/dictation/prepare.ts'
    const prepare = await import(preparePath)
    let next = 0
    prepare.setTestTranscriber(async () => said[next++] ?? '')
  }, SAID)
}

test('a recorded brief keeps what was said with the layers shown, and reaches the agent', async ({
  configuredChat: chat
}) => {
  const page = chat.page
  const [, buttonId] = await makeFrames(page)
  await transcribeInOrder(page)

  await pickMoreTool(page, 'brief')
  const recorder = page.locator('[data-slot="brief-recorder"]')
  await expect(recorder).toHaveAttribute('data-phase', 'recording')
  await expect(recorder.locator('[data-slot="brief-showing"]')).toContainText('Hero title')

  // Talking a while, then showing the button starts a second moment.
  await page.waitForTimeout(1200)
  await page.evaluate((id) => window.kalka?.getStore?.()?.select([id]), buttonId)
  await expect(recorder.locator('[data-slot="brief-showing"]')).toContainText('Buy button')
  await expect(recorder.locator('[data-slot="brief-moments"]')).toContainText('2')
  await page.waitForTimeout(1200)
  await recorder.getByTestId('brief-finish').click()

  const review = page.locator('[data-slot="brief-review"]')
  await expect(review).toBeVisible()
  const moments = review.locator('[data-slot="brief-moment"]')
  await expect(moments).toHaveCount(2)
  await expect(moments.nth(0).locator('[data-slot="brief-moment-layers"]')).toContainText(
    'Hero title'
  )
  await expect(moments.nth(0).locator('textarea')).toHaveValue(SAID[0] ?? '')
  await expect(moments.nth(1).locator('[data-slot="brief-moment-layers"]')).toContainText(
    'Buy button'
  )

  // A word the transcription got wrong is fixed before sending.
  await moments.nth(1).locator('textarea').fill('And this button should be dark green')
  await review.getByTestId('brief-send').click()
  await expect(review).toBeHidden()

  await expect(chat.userMessage()).toContainText('dark green')
  await expect
    .poll(() => page.locator('html').getAttribute('data-last-chat-request'))
    .toContain('Moment 2')
})

test('a moment can be dropped, and dropping the last one discards the brief', async ({
  configuredChat: chat
}) => {
  const page = chat.page
  await makeFrames(page)
  await transcribeInOrder(page)

  await pickMoreTool(page, 'brief')
  const recorder = page.locator('[data-slot="brief-recorder"]')
  await expect(recorder).toHaveAttribute('data-phase', 'recording')
  await page.waitForTimeout(800)
  await recorder.getByTestId('brief-finish').click()

  const review = page.locator('[data-slot="brief-review"]')
  await expect(review.locator('[data-slot="brief-moment"]')).toHaveCount(1)
  await review.locator('[data-slot="brief-moment"]').hover()
  await review.getByTestId('brief-moment-remove').click()
  await expect(recorder).toBeHidden()
})
