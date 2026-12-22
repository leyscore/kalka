import type { Locator } from '@playwright/test'

import { serveModel, serveOpenRouter } from '#tests/helpers/editor/model-servers'
import { expect, test as base } from '#tests/helpers/editor/settings'

/** The guided setup, opened from the models in Settings. */
const test = base.extend<{ setup: Locator }>({
  setup: async ({ page, settings }, use) => {
    const setup = page.getByTestId('ai-setup-dialog')
    await settings.open('Models')
    await page.getByTestId('settings-run-ai-setup').click()
    await expect(setup.getByRole('heading', { name: 'What do you want AI for?' })).toBeVisible()
    await use(setup)
  }
})

test('the guided setup can be left for the full settings', async ({ page, setup }) => {
  await press(setup, 'Advanced settings')
  await expect(setup).toHaveCount(0)
  await expect(page.getByTestId('settings-add-model')).toBeVisible()
})

test('a model on a server of one’s own becomes the design model', async ({
  page,
  settings,
  setup
}) => {
  const address = 'http://ai-setup.test/v1'
  const model = 'qwen3-coder:30b'
  const next = setup.getByRole('button', { name: 'Continue' })
  await serveModel(page, address, model)
  await next.click()
  await setup
    .getByRole('checkbox', { name: 'A model on your computer or your company’s server' })
    .click()
  await next.click()

  // The server is enough to design with, so nothing is asked about paying as you go.
  await expect(setup.getByRole('heading', { name: 'Connect your AI' })).toBeVisible()
  await setup.getByRole('textbox', { name: 'Base URL' }).fill(address)
  await setup.getByRole('textbox', { name: 'Model ID' }).fill(model)
  // A key is always sent, even to a server that does not look at it.
  await setup.getByLabel('API Key').fill('local-server-key')
  await expect(next).toBeDisabled()
  await press(setup, 'Test connection')
  await expect(next).toBeEnabled()
  await next.click()
  await finish(setup)

  // It shows as ready without opening Settings again.
  await expect(settings.model(model)).toBeVisible()
  await expect(settings.model(model).getByText('Connected', { exact: true })).toBeVisible()
  await expect(
    page.getByTestId('settings-model-list').getByText('Design model', { exact: true })
  ).toHaveCount(0)
})

test('signing in with OpenRouter takes no key to paste, and picks a model for each task', async ({
  context,
  page,
  settings,
  setup
}) => {
  const openRouter = await serveOpenRouter(context, { code: 'e2e-code', key: 'sk-or-e2e-key' })
  const next = setup.getByRole('button', { name: 'Continue' })
  await next.click()
  await next.click()
  await press(setup, 'Add OpenRouter, billed by use')
  await expect(next).toBeDisabled()

  const signIn = page.waitForEvent('popup')
  await press(setup, 'Sign in to OpenRouter')
  await (await signIn).waitForEvent('close')
  await expect(
    setup.getByRole('status').filter({ hasText: 'You are signed in to OpenRouter' })
  ).toBeVisible()
  await expect(setup.getByLabel('API Key')).toHaveCount(0)
  // The setup asked OpenRouter about the key itself: there is no connection left to test.
  await expect(next).toBeEnabled()
  expect(openRouter).toEqual({
    trades: [
      { code: 'e2e-code', code_verifier: expect.any(String), code_challenge_method: 'S256' }
    ],
    checks: ['Bearer sk-or-e2e-key']
  })
  await next.click()

  const design = setup.getByRole('combobox', { name: 'Design agent' })
  const fast = setup.getByRole('combobox', { name: 'Small tasks' })
  const recommended = (await fast.innerText()).trim()
  expect(recommended).not.toContain('Same as the agent')
  await settings.pick(fast, 'Same as the agent')
  await expect(fast).toContainText('Same as the agent')
  await press(setup, 'Use recommended setup')
  await expect(fast).toHaveText(recommended)

  // A choice reads "<model>, <provider>". Which models those are is up to the catalog.
  const chosen = [await design.innerText(), recommended].map((choice) =>
    choice.split(', ')[0].trim()
  )
  await finish(setup)
  const connection = page
    .getByTestId('settings-model-list')
    .getByRole('button', { name: /^OpenRouter/ })
  await expect(connection.getByText('Connected', { exact: true })).toBeVisible()
  await connection.click()
  for (const name of chosen) await expect(settings.model(name)).toBeVisible()
})

function press(setup: Locator, name: string): Promise<void> {
  return setup.getByRole('button', { name }).click()
}

/** Ends the setup from its last question. */
async function finish(setup: Locator): Promise<void> {
  await press(setup, 'Finish setup')
  await expect(setup.getByRole('heading', { name: 'AI is ready' })).toBeVisible()
  await press(setup, 'Done')
}
