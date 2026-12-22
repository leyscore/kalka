import { expect, test } from '#tests/helpers/chat/fixture'

test('conversations are kept apart, found by their words, and renamed', async ({
  configuredChat: chat,
  page
}) => {
  await chat.ask('Create the first dashboard')
  await chat.newChat()
  await expect(chat.input).toBeVisible()
  await expect(chat.messages('user')).toHaveCount(0)
  // There is nothing to rename or delete in a conversation that has not begun.
  await chat.actions.click()
  await expect(page.getByTestId('chat-follow-agents')).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Rename', exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('checkbox', { name: 'All chats' })).toHaveCount(0)
  await chat.ask('Create the second dashboard')

  await chat.history.click()
  await page.getByRole('textbox', { name: 'Search conversations…' }).fill('first dashboard')
  await expect(chat.conversation('Create the second dashboard')).toHaveCount(0)
  await chat.conversation('Create the first dashboard').click()
  await expect(chat.userMessage()).toContainText('Create the first dashboard')

  await chat.actions.click()
  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
  await page.getByRole('textbox', { name: 'Conversation title' }).fill('First design')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(chat.history).toContainText('First design')
})

test('the menu of a conversation opens under its button, flush with its right edge', async ({
  configuredChat: chat,
  page
}) => {
  await chat.ask('Create a dashboard')
  const menu = page.getByRole('menu')
  const edges = (locator: typeof menu) =>
    locator.evaluate((element) => element.getBoundingClientRect().toJSON() as DOMRect)
  // Behind an open menu the button is no longer there for assistive technology, nor for a test.
  const button = await edges(chat.actions)
  await chat.actions.click()
  // It slides in, so it is measured once it has arrived.
  await menu.evaluate((element) =>
    Promise.all(element.getAnimations().map(({ finished }) => finished))
  )
  const opened = await edges(menu)
  expect(Math.abs(opened.right - button.right)).toBeLessThan(2)
  expect(Math.abs(opened.top - button.bottom - 6)).toBeLessThan(2)
})

test('a conversation can be read again after a reload', async ({ configuredChat: chat }) => {
  await chat.ask('A durable conversation')
  await chat.newChat()
  await chat.reloadToHistory()
  await chat.conversation('A durable conversation').click()

  await expect(chat.userMessage()).toContainText('A durable conversation')
  await expect(chat.assistantMessage()).toBeVisible()
})
