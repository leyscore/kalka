import type { Page } from '@playwright/test'

import { expect, test } from '#tests/helpers/editor/settings'

const REMEMBER = 'Keep API keys on this device'

test('the secret of a shared storage never shows, and clearing it waits for Save', async ({
  page,
  settings
}) => {
  const storage = settings.window.getByRole('button', { name: /S3 storage/ })
  const secret = settings.window.getByLabel('Secret access key', { exact: true })
  await settings.open('Shared storage')
  await storage.click()
  await settings.field('Endpoint').fill('https://s3.example.com')
  await settings.field('Bucket').fill('designs')
  await expect(settings.button('Copy CORS JSON')).toBeHidden()
  await secret.fill('storage-secret')
  await settings.button('Save').click()

  await storage.click()
  await expect(secret).toHaveValue('')
  await expect(secret).toHaveAttribute('placeholder', /A key is saved/)
  expect(await isReadable(page, 'storage-secret')).toBe(false)

  await settings.button('Clear').click()
  await settings.button('Cancel').click()
  await storage.click()
  await expect(secret).toHaveAttribute('placeholder', /A key is saved/)

  await settings.button('Clear').click()
  await settings.button('Save').click()
  await settings.comeBack('Shared storage')
  await storage.click()
  await expect(settings.field('Endpoint')).toHaveValue('https://s3.example.com')
  await expect(secret).not.toHaveAttribute('placeholder', /A key is saved/)
})

test('an MCP connection keeps its token to itself until it is deleted', async ({ settings }) => {
  const connection = settings.window.getByRole('button', { name: /GitHub/ })
  const saved = settings.window.getByPlaceholder(/A key is saved/)
  const url = settings.field('MCP server URL')
  await settings.open('MCP')
  await settings.draftConnection({
    name: 'GitHub',
    url: 'http://example.com/mcp',
    used: true,
    token: 'secret-mcp-token'
  })
  await settings.button('Save').click()
  await expect(url).toHaveAttribute('aria-invalid', 'true')
  await url.fill('https://example.com/mcp')
  await settings.button('Save').click()
  await expect(connection).toContainText('Enabled')
  await expect(settings.window).not.toContainText('secret-mcp-token')

  await settings.comeBack('MCP')
  await expect(connection).toContainText('https://example.com/mcp')
  await expect(connection).toContainText('Enabled')

  // Clearing the token is one more change to the form: Cancel gives it back, Save does not.
  for (const [end, left] of [
    ['Cancel', 1],
    ['Save', 0]
  ] as const) {
    await connection.click()
    await expect(saved).toBeVisible()
    await settings.button('Clear').click()
    await settings.button(end).click()
    await connection.click()
    await expect(saved).toHaveCount(left)
    if (left) await settings.button('Cancel').click()
  }

  await settings.button('Delete connection').click()
  await expect(settings.question).toContainText(
    'Delete this MCP connection along with its bearer token?'
  )
  await settings.question.getByRole('button', { name: 'Delete connection' }).click()
  await expect(settings.window).toContainText('No service added yet')
})

test('the tools offered to other apps are found by name, turned off and restored', async ({
  page,
  settings
}) => {
  const offered = (name: string, effect: 'read' | 'write') => ({
    name,
    effect,
    description: `About ${name}`,
    availability: 'default',
    capabilities: [`document:${effect}`],
    enabled: true
  })
  await page.route('**/health', (route) =>
    route.fulfill({
      json: {
        status: 'ok',
        tools: [offered('create_shape', 'write'), offered('get_page_tree', 'read')]
      }
    })
  )
  const signIn = page.getByTestId('settings-mcp-authentication')
  const search = page.getByRole('searchbox', { name: 'Search tools' })
  const createShape = settings.toggle('create_shape')
  await settings.reload()
  await settings.open('MCP')

  await expect(signIn).toBeChecked()
  await signIn.click()
  await settings.reload()
  await settings.turnTo('MCP')
  await expect(signIn).not.toBeChecked()
  await signIn.click()

  await page.getByTestId('settings-choose-tools').click()
  await search.fill('create_shape')
  await expect(createShape).toBeVisible()
  await expect(settings.toggle('get_page_tree')).toBeHidden()
  await createShape.click()

  await settings.reload()
  await settings.turnTo('MCP')
  await page.getByTestId('settings-choose-tools').click()
  await expect(createShape).not.toBeChecked()
  await settings.button('Restore defaults').click()
  await expect(createShape).toBeChecked()
})

test('models are kept with the tasks they were given', async ({ page, settings }) => {
  const forTask = (task: string) => page.getByTestId(`settings-model-assignment-${task}`)
  const team = [
    { task: 'fast', name: 'Fast model', provider: 'Google AI' },
    { task: 'vision', name: 'Vision model', provider: 'OpenRouter' }
  ]
  await settings.open('Models')
  for (const model of team) {
    await settings.draftModel(model)
    await settings.button('Save model').click()
  }
  for (const { task, name } of team) await settings.pick(forTask(task), name)

  await settings.comeBack('Models')
  for (const { task, name } of team) {
    await expect(settings.model(name)).toBeVisible()
    await expect(forTask(task)).toContainText(name)
  }
})

test('the agent that designs is chosen in the menu of the chat, with how hard it thinks', async ({
  page,
  settings
}) => {
  const design = page.getByTestId('settings-model-assignment-design')
  const menu = page.getByTestId('settings-model-menu')
  await settings.open('Models')
  await settings.draftModel({ name: 'Second model', provider: 'OpenRouter' })
  await settings.button('Save model').click()

  await design.click()
  await menu.getByRole('textbox', { name: 'Search models…' }).fill('second')
  await expect(menu.getByRole('option', { name: /Second model/ })).toHaveCount(1)
  await menu.getByRole('option', { name: /Second model/ }).click()
  await menu.getByRole('option', { name: 'High', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(design).toContainText('Second model')
  await expect(design).toContainText('High')
})

test('a key is remembered until it is cleared and keys stop being remembered', async ({
  page,
  settings
}) => {
  const agent = page.getByRole('tab', { name: 'AI' })
  const setUp = page.getByTestId('provider-setup-open-settings')
  const ask = page.getByTestId('chat-input')
  const firstModel = page.getByTestId('settings-model-list').locator('[data-model-id]').first()
  await agent.click()
  await setUp.click()
  await expect(settings.toggle(REMEMBER)).toBeChecked()
  await firstModel.click()
  await settings.pick(page.getByTestId('settings-model-provider'), 'OpenRouter')
  await settings.field('Name').fill('Claude Sonnet')
  await settings.modelKey.fill('sk-or-remembered-test-key')
  await settings.button('Save model').click()
  await settings.leave()
  await expect(ask).toBeVisible()

  await settings.reload()
  await agent.click()
  await expect(ask).toBeVisible()

  await settings.open('Models')
  await firstModel.click()
  await page.getByTestId('provider-settings-clear-key').click()
  await settings.button('Cancel').click()
  await settings.toggle(REMEMBER).click()
  await settings.leave()
  await settings.reload()
  await agent.click()
  await expect(setUp).toBeVisible()
})

test('how long keys are kept is said beside the models', async ({ page, settings }) => {
  const panel = page.getByTestId('settings-ai-panel')
  const remember = panel.getByRole('switch', { name: REMEMBER })
  const forNow = panel.getByText('Your keys are forgotten when this session closes.')
  await settings.open('Models')
  await expect(remember).toBeChecked()
  await expect(forNow).toBeHidden()

  await remember.click()
  await expect(remember).not.toBeChecked()
  await expect(forNow).toBeVisible()

  await remember.click()
  await expect(remember).toBeChecked()
  await expect(forNow).toBeHidden()
  // A browser has no such thing.
  await expect(page.getByText('system credential store', { exact: false })).toHaveCount(0)
})

/** Whether what the browser keeps for the app holds these words as they were typed. */
function isReadable(page: Page, words: string): Promise<boolean> {
  return page.evaluate((secret) => {
    // oxlint-disable-next-line kalka/no-direct-storage-access -- Looks for a leaked secret in what the browser keeps.
    return Object.values(localStorage).some((kept: string) => kept.includes(secret))
  }, words)
}
