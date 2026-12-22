import type { Page } from '@playwright/test'

import { expect, test } from '#tests/helpers/chat/fixture'

/** Screens an agent found show in large over the canvas, to pick from. */

const SCREENS = [
  { file: 'calendar', label: 'Calendar and times', ground: '#ffffff', ink: '#2f5bea' },
  { file: 'photo', label: 'Photo first', ground: '#161c22', ink: '#c99a5b' },
  { file: 'list', label: 'List of workshops', ground: '#f4eee6', ink: '#8c9a7e' },
  { file: 'slot', label: 'One slot only', ground: '#d5e4cf', ink: '#2f4a33' }
]

/** Asks as an agent does, with pictures; `answers` in the page then holds what it gets back. */
async function askWithPictures(page: Page): Promise<void> {
  await page.route('https://shots.example/**', (route) => {
    const screen = SCREENS.find(({ file }) => route.request().url().includes(file))
    return route.fulfill({
      contentType: 'image/svg+xml',
      headers: { 'access-control-allow-origin': '*' },
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="390" height="844"><rect width="390" height="844" fill="${screen?.ground}"/><rect x="24" y="80" width="342" height="300" rx="16" fill="${screen?.ink}"/><rect x="24" y="760" width="342" height="52" rx="26" fill="${screen?.ink}"/></svg>`
    })
  })
  await page.evaluate(
    async (images) => {
      const queuePath = '/src/app/ai/questions/queue.ts'
      const { askUserInPanel } = await import(queuePath)
      Object.assign(window, {
        answers: askUserInPanel([{ question: 'Which of these speak to you?', images }], 'Pebble')
      })
    },
    SCREENS.map(({ file, label }) => ({
      url: `https://shots.example/${file}.svg`,
      label,
      credit: 'Mobbin'
    }))
  )
}

const answers = (page: Page) =>
  page.evaluate(() => (window as unknown as { answers: Promise<{ answer: string }[]> }).answers)

test('screens the agent found are picked in large, over the canvas', async ({
  configuredChat: chat
}) => {
  const page = chat.page
  await askWithPictures(page)
  const board = page.getByTestId('found-screens')
  await expect(board.getByTestId('found-screen')).toHaveCount(4)
  await expect(page.getByTestId('agent-question-image')).toHaveCount(0)
  const use = page.getByTestId('found-screens-use')
  await expect(use).toBeDisabled()
  await board.getByRole('button', { name: 'Calendar and times' }).click()
  await board.getByRole('button', { name: 'One slot only' }).click()
  await expect(board.getByRole('status')).toHaveText('2 picked')

  // Back in the chat, what was picked is kept.
  await board.getByRole('button', { name: 'See in the chat' }).click()
  await expect(board).toHaveCount(0)
  await expect(page.locator('[data-test-id="agent-question-image"][data-state="on"]')).toHaveCount(
    2
  )
  await page.getByRole('button', { name: 'See in large' }).click()

  await use.click()
  await expect(board).toHaveCount(0)
  const [answer] = await answers(page)
  expect(answer?.answer).toContain('Calendar and times')
  expect(answer?.answer).toContain('One slot only')
  expect(answer?.answer).not.toContain('Photo first')
})

test('none of them sends the agent looking again', async ({ configuredChat: chat }) => {
  const page = chat.page
  await askWithPictures(page)
  const board = page.getByTestId('found-screens')
  await board.getByRole('button', { name: 'Photo first' }).click()
  await board.getByRole('button', { name: 'Look for others' }).click()
  await expect(board).toHaveCount(0)
  expect((await answers(page))[0]?.answer).toBe('None of these. Look for others.')
})
