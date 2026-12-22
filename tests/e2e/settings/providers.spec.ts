import { expect, test, type Page } from '@playwright/test'

import type * as ModelStore from '@/app/ai/models/store'

async function openModels(page: Page) {
  await page.goto('/settings/ai')
  const list = page.getByTestId('settings-model-list')
  await expect(list).toBeVisible({ timeout: 15_000 })
  return list
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }

/** Accepts any key, as Anthropic does with a good one. */
async function serveAnthropic(page: Page) {
  await page.route('https://api.anthropic.com/**', (route) =>
    route.fulfill({
      headers: CORS,
      json: {
        id: 'msg-test',
        type: 'message',
        role: 'assistant',
        model: 'claude',
        content: [{ type: 'text', text: 'ok' }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 }
      }
    })
  )
}

/** Stands in for a server of one's own. */
async function serveCompatible(page: Page) {
  await page.route('http://own-server.test/**', (route) =>
    route.fulfill({
      headers: CORS,
      json: {
        id: 'chat-test',
        object: 'chat.completion',
        created: 0,
        model: 'own-model',
        choices: [
          { index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }
        ],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }
      }
    })
  )
}

/** Fills in the open form, tries the connection and keeps it. */
async function finish(page: Page) {
  const setup = page.getByTestId('settings-connect')
  await setup.getByLabel('API Key').fill('test-key')
  await setup.getByRole('button', { name: 'Test connection' }).click()
  await setup.getByTestId('connect-start').click()
  await expect(setup).toHaveCount(0)
}

test('a provider is found, connected with its key and moves to the connections', async ({
  page
}) => {
  await serveAnthropic(page)
  const list = await openModels(page)
  const providers = page.getByTestId('settings-providers')
  await page.getByRole('searchbox', { name: 'Search providers' }).fill('anth')
  await expect(providers.getByRole('button')).toHaveCount(1)

  await page.getByRole('button', { name: 'Connect: Anthropic' }).click()
  await finish(page)
  await expect(list.getByRole('button', { name: /^Anthropic/ })).toContainText('Connected')
  await expect(page.getByText('No results')).toBeVisible()
})

test('a second provider leaves the design model as it is, and one connection unfolds its models', async ({
  page
}) => {
  await serveAnthropic(page)
  await serveCompatible(page)
  const list = await openModels(page)
  await page.getByRole('button', { name: 'Connect: Anthropic' }).click()
  await finish(page)
  const design = page.getByTestId('settings-model-assignment-design')
  const before = (await design.textContent()) ?? ''
  await page.getByTestId('settings-connect-server').click()
  await page.getByRole('textbox', { name: 'Base URL' }).fill('http://own-server.test/v1')
  await page.getByRole('textbox', { name: 'Model ID' }).fill('own-model')
  await finish(page)
  await expect(list.locator('[data-model-id]', { hasText: 'own-model' })).toContainText('Connected')
  await expect(design).toHaveText(before)

  await page.evaluate(async () => {
    const path = '/src/app/ai/models/store.ts'
    const { aiModelSettings } = (await import(path)) as typeof ModelStore
    const { models } = aiModelSettings.value
    models.push({ ...models[0], id: 'model-second', name: 'A second model' })
  })
  const second = list.locator('[data-model-id]', { hasText: 'A second model' })
  await expect(second).toHaveCount(0)
  await list.getByRole('button', { name: /^Anthropic/ }).click()
  await second.click()
  await expect(page.getByTestId('settings-model-editor')).toBeVisible()
})
