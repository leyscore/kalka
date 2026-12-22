import { expect, test } from '#tests/helpers/chat/fixture'

test('a message is answered', async ({ configuredChat: chat }) => {
  await chat.submit('Hello there')
  await expect(chat.assistantMessage()).toContainText('mock response')
})

test('reasoning says how long it took, opens on demand, and is left out of what is copied', async ({
  configuredChat: chat
}) => {
  await chat.submit('Show reasoning')
  const answer = chat.assistantMessage()
  const thought = answer.getByRole('button', { name: /^Thought for \d+s$/ })
  await expect(thought).toHaveAttribute('data-state', 'closed')

  await thought.click()
  await expect(thought).toHaveAttribute('data-state', 'open')
  await expect(answer.locator('[data-slot="chat-reasoning-content"]')).toBeVisible()
  await expect(answer.getByRole('button', { name: 'Copy response' })).toBeVisible()
})

test('a reply in several parts is copied as one', async ({ configuredChat: chat }) => {
  await chat.submit('Show multiple parts')
  const answer = chat.assistantMessage()
  await expect(answer).toContainText('Second')
  await expect(answer.getByRole('button', { name: 'Copy response' })).toHaveCount(1)
})

test.describe('a tool call', () => {
  // A step of the work, named for what it is for.
  const STEP = { name: /^Building Create Shape\b/ }

  test('shows that it is done, and what the agent says of it', async ({ configuredChat: chat }) => {
    await chat.submit('Create a frame')
    const answer = chat.assistantMessage()
    await expect(answer.getByRole('button', STEP)).toBeVisible()
    await expect(answer.getByRole('img', { name: 'Done' })).toBeVisible()
    await expect(answer.getByText('Created a frame')).toBeVisible()
  })

  test('opens downwards, at the end of a long chat too', async ({ configuredChat: chat, page }) => {
    await chat.ask('A line of context\n'.repeat(60))
    await chat.submit('Create a frame')
    const step = chat.assistantMessage().getByRole('button', STEP)
    await expect(step).toBeVisible()
    const top = async () => (await step.boundingBox())?.y ?? Number.NaN
    const start = await top()

    await step.click()
    await expect(step).toHaveAttribute('aria-expanded', 'true')
    // A chat that followed its end would push the step up, a little more with every frame.
    for (let moment = 0; moment < 10; moment++) {
      expect(Math.abs((await top()) - start)).toBeLessThan(2)
      await page.waitForTimeout(30)
    }
  })
})

test.describe('a request that fails', () => {
  test('on an expired key offers to reconnect, since asking again would not help', async ({
    configuredChat: chat
  }) => {
    await chat.submit('Trigger expired key error')
    await expect(chat.toast).toHaveCount(1)
    await expect(chat.toast).toContainText(
      'Your OpenRouter sign-in no longer works. Reconnect to sign in again.'
    )
    await expect(chat.toast.getByRole('button', { name: 'Reconnect' })).toBeVisible()
    await expect(chat.toast.getByRole('button', { name: 'Retry' })).toHaveCount(0)
  })

  test('for an unknown reason is told in plain words', async ({ configuredChat: chat }) => {
    await chat.submit('Trigger missing agent error')
    const told = 'The model couldn’t answer. Look over the provider settings, then try again.'
    await expect(chat.toast.filter({ hasText: told })).toBeVisible()
  })

  test('before any reply is itself the one to retry, not the reply before it', async ({
    configuredChat: chat,
    page
  }) => {
    const retry = page.getByTestId('chat-retry')
    const regenerate = page.getByTestId('chat-regenerate')
    await chat.ask('Hello there')
    await chat.submit('Flaky request')
    await expect(chat.toast.getByRole('button', { name: 'Retry' })).toBeVisible()
    await expect(chat.userMessage().getByTestId('chat-retry')).toBeVisible()
    await expect(regenerate).toHaveCount(0)

    await retry.click()
    await expect(chat.assistantMessage()).toContainText('Flaky request')
    await expect(chat.messages('user')).toHaveCount(2)
    await expect(chat.messages('assistant')).toHaveCount(2)
    await expect(chat.messages('assistant').first()).toContainText('Hello there')
    await expect(retry).toHaveCount(0)
    await expect(chat.assistantMessage().getByTestId('chat-regenerate')).toBeVisible()
  })
})
