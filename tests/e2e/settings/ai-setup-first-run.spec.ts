import type { Page } from '@playwright/test'

import { browserHolding, PAST_THE_WELCOME, PREFERENCES } from '#tests/helpers/editor/browser-state'
import { openEditor } from '#tests/helpers/editor/session'
import { expect, test } from '#tests/helpers/editor/settings'

/** Opens the app as a person does. `?test` would keep the first-run offers away. */
const launch = (page: Page) => openEditor(page, '/')
const offer = (page: Page) => page.getByTestId('ai-setup-dialog')

test.describe('a fresh install', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('is welcomed once, with no offer to set up AI on top', async ({ page }) => {
    const welcome = page.getByTestId('welcome')
    await launch(page)
    await expect(welcome.getByRole('heading', { level: 2 })).toBeVisible()
    await welcome.getByRole('button', { name: 'Skip setup' }).click()

    for (const visit of ['first', 'second']) {
      if (visit === 'second') await launch(page)
      await expect(welcome).toHaveCount(0)
      await expect(offer(page)).toHaveCount(0)
    }
  })
})

test.describe('an install past the welcome', () => {
  test.use({ storageState: browserHolding({ [PREFERENCES]: PAST_THE_WELCOME }) })

  test('is still offered to set up AI, once', async ({ page }) => {
    await launch(page)
    await expect(offer(page).getByRole('heading', { name: 'Welcome to Kalka' })).toBeVisible()
    await offer(page).getByRole('button', { name: 'Start designing' }).click()
    await expect(offer(page)).toHaveCount(0)

    await launch(page)
    await expect(offer(page)).toHaveCount(0)
  })
})

test.describe('an install with a model', () => {
  const anthropic = 'connection-anthropic'
  const sonnet = {
    id: 'model-sonnet',
    connectionId: anthropic,
    name: 'Claude Sonnet 5',
    modelID: 'claude-sonnet-5',
    customModelID: '',
    capabilities: ['tools', 'vision']
  }
  const models = {
    version: 1,
    connections: [
      {
        id: anthropic,
        credentialProfileId: anthropic,
        providerID: 'anthropic',
        customAPIType: 'completions',
        customBaseURL: ''
      }
    ],
    models: [sonnet],
    assignments: { design: sonnet.id, review: 'design', fast: 'design', vision: 'design' }
  }
  test.use({
    storageState: browserHolding({
      [PREFERENCES]: PAST_THE_WELCOME,
      'kalka:ai-model-settings': models
    })
  })

  test('is never offered to set up AI', async ({ page }) => {
    await launch(page)
    await expect(offer(page)).toHaveCount(0)
  })
})
