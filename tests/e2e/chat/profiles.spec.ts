import { CanvasHelper } from '#tests/helpers/canvas'
import { expect, test } from '#tests/helpers/chat/fixture'
import { ChatHarness } from '#tests/helpers/chat/harness'
import {
  CATALOG_ONLY_MODEL,
  routeModelCatalog,
  routeOpenRouterKey
} from '#tests/helpers/chat/providers'

test('the list of models says where each runs and what it can see', async ({
  configuredChat: chat,
  page
}) => {
  await chat.profileTrigger.click()

  await expect(page.getByText('Pebble', { exact: true })).toBeVisible()
  const model = page.getByRole('option', { name: /Claude Sonnet/ })
  await expect(model).toContainText('OpenRouter')
  await expect(model.getByLabel('Supports image input')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Set up models and roles…' })).toBeVisible()
})

test('the menu narrows as you type, and sets how hard the model thinks', async ({
  configuredChat: chat,
  page
}) => {
  await chat.profileTrigger.click()
  const search = page.getByRole('textbox', { name: 'Search models…' })
  await expect(search).toBeFocused()
  await search.fill('no such model')
  await expect(page.getByText('No model has this name')).toBeVisible()
  await search.fill('sonnet')
  await expect(page.getByRole('option', { name: /Claude Sonnet/ })).toBeVisible()

  const high = page
    .getByTestId('chat-effort-list')
    .getByRole('option', { name: 'High', exact: true })
  await high.click()
  await expect(high).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('chat-model-menu')).toHaveCount(0)
  await expect(chat.profileTrigger).toContainText('Claude Sonnet')
  await expect(chat.profileTrigger).toContainText('High')
})

test('a model the catalog does not know can be typed in', async ({
  configuredChat: chat,
  page
}) => {
  await chat.openModel()
  await page.getByLabel('Model ID').click()
  // A short list shows until the catalog arrives and takes its place.
  await expect(page.getByRole('option', { name: CATALOG_ONLY_MODEL })).toBeVisible()
  await page.getByRole('option', { name: 'Custom model…' }).click()
  await page.getByTestId('provider-settings-custom-model').fill('my-lab/my-own-model')
  await chat.saveModel()

  await expect(chat.profileTrigger).toContainText('Claude Sonnet')
})

test('a missing key is one link away', async ({ configuredChat: chat, page }) => {
  await chat.openModel()
  const link = page.getByRole('link', { name: 'Get API key' })
  await expect(link).toHaveAttribute('href', 'https://openrouter.ai/keys')
})

test('asking again after replacing a key uses the new one', async ({ page }) => {
  // The real provider client, with only the network played.
  await routeModelCatalog(page)
  const keysShown = await routeOpenRouterKey(page, 'sk-or-valid', 'Hello again')
  const chat = new ChatHarness(page)
  await chat.open()
  await new CanvasHelper(page).waitForInit()
  await chat.configureOpenRouter('sk-or-expired')
  await chat.submit('Say hello')
  await expect(chat.toast.getByRole('button', { name: 'Reconnect' })).toBeVisible()

  await chat.openModel()
  await chat.apiKeyInput.fill('sk-or-valid')
  await chat.saveModel()
  await chat.assistantMessage().getByTestId('chat-regenerate').click()

  await expect(chat.assistantMessage()).toContainText('Hello again')
  expect(keysShown).toEqual(['sk-or-expired', 'sk-or-valid'])
  await expect(chat.toast, 'what failed is no longer told').toHaveCount(0)
})
