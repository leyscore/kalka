import type { Page } from '@playwright/test'

import { expect, test } from '#tests/helpers/chat/fixture'

async function openHomePrompt(page: Page) {
  await page.getByTestId('tabbar-home').click()
  const home = page.getByTestId('recent-files-home')
  await expect(home).toBeVisible()
  return {
    home,
    prompt: home.getByRole('textbox', { name: 'Ask your agent for a design' }),
    send: home.getByTestId('chat-send-button')
  }
}

test('sending on Home opens a new document and sends the prompt to its chat', async ({
  configuredChat: chat
}) => {
  const { home, prompt, send } = await openHomePrompt(chat.page)

  await prompt.fill('A pricing page for a coffee shop')
  await send.click()

  await expect(home).toBeHidden()
  await expect(chat.chatTab).toHaveAttribute('data-state', 'active')
  await expect(chat.userMessage()).toHaveText('A pricing page for a coffee shop')
  await expect(chat.assistantMessage()).toBeVisible()
})

test('without a model, Home says AI needs connecting and keeps a prompt typed anyway', async ({
  chat
}) => {
  const { home, prompt } = await openHomePrompt(chat.page)
  await expect(prompt).toHaveAttribute('placeholder', /^Connect an AI provider/)
  const connect = home.getByRole('button', { name: 'Connect AI', exact: true })
  await expect(connect).toBeVisible()

  await prompt.fill('A portfolio for a photographer')
  await prompt.press('Enter')

  const setup = chat.page.getByTestId('ai-setup-dialog')
  await expect(setup).toBeVisible()
  await chat.page.keyboard.press('Escape')
  await expect(setup).toBeHidden()
  await expect(prompt).toHaveValue('A portfolio for a photographer')
})

test('the request takes the keyboard, and its versions go with it', async ({
  configuredChat: chat
}) => {
  const { home, prompt } = await openHomePrompt(chat.page)
  await expect(prompt).toBeFocused()

  await home.getByTestId('chat-versions-selector').click()
  await expect(chat.page.getByTestId('chat-versions-states')).toHaveCount(0)
  await chat.page.getByTestId('chat-versions-2').click()
  await expect(home.getByTestId('chat-versions-selector')).toContainText('2 versions')
})

test('a link alone offers three things to do with it', async ({ configuredChat: chat }) => {
  const { page } = chat
  await page.route('https://studio.example.test/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      headers: { 'access-control-allow-origin': '*' },
      body: '<!doctype html><title>Studio</title><main><h1>Studio North</h1></main>'
    })
  )
  const { home, prompt } = await openHomePrompt(page)
  const choices = home.getByTestId('home-link')

  await prompt.fill('A page like https://studio.example.test/')
  await expect(choices).toHaveCount(0)
  await prompt.fill('https://studio.example.test/')
  await expect(choices).toContainText('studio.example.test')

  await choices.getByRole('button', { name: /^Copy it/ }).click()
  await expect(home).toBeHidden()
  await expect(page.locator('[data-slot="tab-item"]').filter({ hasText: 'studio' })).toBeVisible()

  // The link is used up: Home asks its question again.
  await page.getByTestId('tabbar-home').click()
  await expect(prompt).toHaveValue('')
})

test('a request half written waits on Home while a design is open', async ({
  configuredChat: chat
}) => {
  const { prompt } = await openHomePrompt(chat.page)
  await prompt.fill('A landing page for a')
  await chat.page.getByTestId('tabbar-tab').first().click()
  await expect(prompt).toHaveCount(0)
  await chat.page.getByTestId('tabbar-home').click()
  await expect(prompt).toHaveValue('A landing page for a')
})

test('taking inspiration from a link sends the agent to look at it', async ({
  configuredChat: chat
}) => {
  const { home, prompt } = await openHomePrompt(chat.page)
  await prompt.fill('https://studio.example.test/')
  await home.getByTestId('home-link-inspire').click()
  await expect(home).toBeHidden()
  await expect(chat.userMessage()).toContainText('Look at https://studio.example.test/')
})

test('a link that does not open says why beside the choices', async ({ chat }) => {
  await chat.page.route('https://studio.example.test/**', (route) =>
    route.fulfill({
      status: 404,
      headers: { 'access-control-allow-origin': '*' },
      body: ''
    })
  )
  const { home, prompt } = await openHomePrompt(chat.page)
  await prompt.fill('https://studio.example.test/')
  await home.getByTestId('home-link-copy').click()
  await expect(home.getByRole('alert')).toContainText('404')
  await prompt.fill('https://studio.example.test/other')
  await expect(home.getByRole('alert')).toHaveCount(0)
})

test('the prompt keeps its quiet border when clicked, and shows it when reached with Tab', async ({
  chat
}) => {
  const { prompt } = await openHomePrompt(chat.page)
  const box = chat.page.locator('[data-slot="home-prompt"] [data-slot="input-group"]').first()
  const border = () => box.evaluate((element) => getComputedStyle(element).borderTopColor)

  await prompt.blur()
  const quiet = await border()
  await prompt.click()
  expect(await border()).toBe(quiet)

  await chat.page.keyboard.press('Shift+Tab')
  await chat.page.keyboard.press('Tab')
  await expect(prompt).toBeFocused()
  expect(await border()).not.toBe(quiet)
})
