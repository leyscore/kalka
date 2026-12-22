import type { Page } from '@playwright/test'

import { expect, test } from '#tests/helpers/chat/fixture'
import type { ChatHarness } from '#tests/helpers/chat/harness'
import { transportsIn } from '#tests/helpers/chat/in-page'

const triggers = (page: Page) => page.locator('[data-slot="chat-reasoning-trigger"]')
const thoughts = (page: Page) => page.locator('[data-slot="chat-reasoning-content"]')
const display = (page: Page) => page.getByRole('combobox', { name: 'Reasoning display' })

async function showReasoning(chat: ChatHarness, option: string): Promise<void> {
  await chat.openSettings()
  await display(chat.page).click()
  await chat.page.getByRole('option', { name: option, exact: true }).click()
  await chat.closeSettings()
}

test('shown while the model thinks, reasoning closes with the answer unless it was opened by hand', async ({
  configuredChat: chat,
  page
}) => {
  await showReasoning(chat, 'Expand while thinking')
  const transports = await transportsIn(page)
  const thinking = await transports.evaluateHandle((play) => play.thinkAloud())
  const conclude = () => thinking.evaluate((reply) => reply.conclude())

  await chat.submit('Inspect the layout')
  await expect(triggers(page)).toHaveAttribute('aria-expanded', 'true')
  await conclude()
  await expect(triggers(page)).toHaveAttribute('aria-expanded', 'false')

  await chat.submit('Inspect it again')
  const second = triggers(page).nth(1)
  await expect(second).toHaveAttribute('aria-expanded', 'true')
  await second.click()
  await second.click()
  // The clock is the test's own from here, so waiting for it to close takes no time.
  await page.clock.install()
  await conclude()
  await expect(chat.assistantMessage()).toContainText('Finished inspecting')
  await page.clock.runFor(1500)
  await expect(second).toHaveAttribute('aria-expanded', 'true')
})

test('opening old reasoning stays where the reader is, and does not move when motion is reduced', async ({
  configuredChat: chat,
  page
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const view = () =>
    chat.transcript.evaluate(({ scrollTop, scrollHeight, clientHeight }) => ({
      above: scrollTop,
      below: scrollHeight - clientHeight - scrollTop
    }))
  await chat.ask('Show reasoning')
  await expect(triggers(page)).toHaveAttribute('aria-expanded', 'false')
  await chat.ask('One more line\n'.repeat(60))
  await chat.transcript.evaluate((transcript) => transcript.scrollTo({ top: 0 }))

  await triggers(page).click()
  await expect(triggers(page)).toHaveAttribute('aria-expanded', 'true')
  await expect(thoughts(page)).toHaveCSS('animation-name', 'none')
  await expect.poll(async () => (await view()).below).toBeGreaterThan(500)
  expect((await view()).above).toBeLessThan(30)

  await page.getByRole('button', { name: 'Jump to latest' }).click()
  await expect.poll(async () => (await view()).below).toBeLessThan(3)
})

test('how reasoning shows is chosen in Settings and kept', async ({
  configuredChat: chat,
  page
}) => {
  await chat.openSettings()
  await expect(display(page)).toContainText('Collapsed by default')
  await chat.closeSettings()
  await showReasoning(chat, 'Expanded by default')

  await chat.submit('Show your reasoning')
  await expect(triggers(page)).toHaveAttribute('aria-expanded', 'true')
  await triggers(page).click()
  await expect(triggers(page)).toHaveAttribute('aria-expanded', 'false')
  await expect(thoughts(page)).toHaveCSS('animation-name', 'collapsible-up')
  await expect(thoughts(page)).toBeHidden()

  await page.reload()
  await chat.chatTab.click()
  await chat.openSettings()
  await expect(display(page)).toContainText('Expanded by default')
})
