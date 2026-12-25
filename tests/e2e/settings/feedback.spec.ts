import type { Page } from '@playwright/test'

import { boxOf } from '#tests/helpers/editor/session'
import { expect, test, whileKeysCannotBeStored } from '#tests/helpers/editor/settings'

const REQUIRED = 'This field can’t be empty.'
const NOT_SAVED = 'Your changes weren’t saved. Look over the settings, then try again.'
const PARTLY_SAVED = 'Part of your changes may be saved. Look over the settings, then try again.'
/** The red of the dark theme. */
const ERROR_RED = 'rgb(250, 133, 133)'

test.describe('a model', () => {
  test('that misses fields says so, and takes the keyboard to the first of them', async ({
    page,
    settings
  }) => {
    const form = page.getByTestId('settings-model-editor')
    const refused = form.locator('[aria-invalid="true"]')
    const name = settings.field('Name')
    const save = settings.button('Save model')
    await page.emulateMedia({ colorScheme: 'dark' })
    await settings.open('Models')
    await page.getByTestId('settings-add-model').click()
    await expect(refused).toHaveCount(0)

    // Leaving a field empty marks that field only.
    await name.fill('')
    await name.press('Tab')
    await expect(name).toHaveAttribute('aria-invalid', 'true')
    await expect(refused).toHaveCount(1)

    await save.click()
    await settings.expectRefused(name, /^This field can’t be empty\./)
    await expect(name).toHaveCSS('border-top-color', ERROR_RED)
    await expect(form.getByRole('alert').first()).toHaveCSS('color', ERROR_RED)
    // The error reads before the hint, and is drawn above it.
    const [error, hint] = await describedBy(
      page,
      (await name.getAttribute('aria-describedby')) ?? ''
    )
    expect(error.y + error.height).toBeLessThanOrEqual(hint.y)

    await name.fill('My model')
    await expect(name).toHaveAttribute('aria-invalid', 'false')
    await page.getByTestId('provider-test-connection').click()
    await expect(refused.first()).toBeFocused()
  })

  test('saved without its key says what happened, and saving again adds no second one', async ({
    page,
    settings
  }) => {
    await settings.open('Models')
    await settings.draftModel({
      name: 'Partial model',
      provider: 'Google AI',
      key: 'test-only-key'
    })

    await whileKeysCannotBeStored(page, async () => {
      await settings.button('Save model').click()
      await expect(page.getByText(PARTLY_SAVED)).toBeVisible()
      await expect(settings.modelKey).toHaveValue('test-only-key')
    })

    await settings.button('Save model').click()
    await expect(settings.model('Partial model')).toHaveCount(1)
  })

  test('that is the only one able to design cannot be deleted', async ({ page, settings }) => {
    const designer = await page.evaluate(async () => {
      const path = '/src/app/ai/models/index.ts'
      const models = await import(path)
      const writer = Object.assign(models.createModelProfileDraft(), {
        name: 'Text only',
        providerID: 'google',
        customModelID: 'text-only',
        capabilities: []
      })
      models.saveModelProfileDraft(writer)
      return models.resolveAIModelRole('design')?.profile.name
    })
    await settings.open('Models')
    await expect(settings.model('Text only')).toBeVisible()

    await settings.model(designer).click()
    await expect(settings.button('Save model')).toBeVisible()
    await expect(settings.button('Delete model')).toHaveCount(0)
  })
})

test('shared storage checks its address to save and its keys only to test', async ({
  page,
  settings
}) => {
  const workspace = page.getByTestId('settings-storage-open-workspace')
  const endpoint = settings.field('Endpoint')
  await settings.open('Shared storage')
  await expect(workspace).toHaveCount(0)
  await settings.window.getByRole('button', { name: /S3 storage/ }).click()

  await settings.button('Save').click()
  await settings.expectRefused(endpoint, /^This field can’t be empty\./)

  await endpoint.fill('https://example.com')
  await settings.field('Bucket').fill('designs')
  await expect(endpoint).toHaveAttribute('aria-invalid', 'false')
  await page.getByTestId('settings-storage-test').click()
  await settings.expectRefused(settings.field('Access key ID'), REQUIRED)

  await settings.button('Cancel').click()
  await expect(workspace).toHaveCount(0)
})

test('an image service says its key is optional, and keeps one that could not be saved', async ({
  page,
  settings
}) => {
  const service = settings.window.getByRole('button', { name: /Pexels/ })
  const dialog = page.getByRole('dialog', { name: 'Pexels', exact: true })
  const key = dialog.getByRole('textbox', { name: 'API key', exact: true })
  const save = dialog.getByRole('button', { name: 'Save', exact: true })
  const explanation = 'Optional: a key turns this service on.'
  await settings.open('Images and photos')
  await service.click()
  // A small window over the list, ready to paste in.
  await expect(key).toBeFocused()
  await expect(page.getByRole('link', { name: 'Get API key' })).toHaveAttribute(
    'href',
    'https://www.pexels.com/api/'
  )
  await expect(key).toHaveAccessibleDescription(explanation)
  await key.fill('test-only-replacement')

  await whileKeysCannotBeStored(page, async () => {
    await save.click()
    await expect(page.getByRole('alert', { name: NOT_SAVED, exact: true })).toBeVisible()
    // The key itself is not at fault.
    await expect(key).toHaveValue('test-only-replacement')
    await expect(key).not.toHaveAttribute('aria-invalid', 'true')
    await expect(key).toHaveAccessibleDescription(explanation)
    await expect(save).toBeEnabled()
  })

  // A click beside the window does not throw the key away.
  await page.mouse.click(5, 5)
  await expect(key).toHaveValue('test-only-replacement')

  await save.click()
  await expect(dialog).toBeHidden()
  await expect(service).toContainText('Configured')
  await expect(service).toBeFocused()
})

test('an MCP connection in use asks for its token, and keeps one that could not be saved', async ({
  page,
  settings
}) => {
  const token = settings.field('Bearer token')
  await settings.open('MCP')
  await settings.draftConnection({
    name: 'Test server',
    url: 'https://example.com/mcp',
    used: true,
    token: ''
  })
  await settings.button('Save').click()
  await settings.expectRefused(token, /./)
  await token.fill('test-only-replacement')
  await expect(token).toHaveAttribute('aria-invalid', 'false')

  await whileKeysCannotBeStored(page, async () => {
    await settings.button('Save').click()
    for (const words of [NOT_SAVED, PARTLY_SAVED]) {
      await expect(page.getByText(words, { exact: true })).toBeVisible()
    }
    await expect(token).toHaveValue('test-only-replacement')
    await expect(settings.button('Save')).toBeEnabled()
  })
})

test('an MCP connection is refused in the language of the app', async ({ page, settings }) => {
  const name = settings.field('Название подключения')
  const url = settings.field('URL сервера MCP')
  await settings.open()
  await settings.pick(page.getByTestId('settings-language'), 'Русский')
  await settings.turnTo('MCP')
  await settings.button('Добавить подключение').click()

  await settings.button('Сохранить').click()
  await settings.expectRefused(name, /Это поле обязательно\./)
  await name.fill('Мой сервер')
  await expect(name).toHaveAttribute('aria-invalid', 'false')

  await url.fill('http://example.com/mcp')
  await url.press('Tab')
  await expect(url).toHaveAccessibleDescription(/Используйте HTTPS/)
  await expect(page.getByText(REQUIRED, { exact: true })).toHaveCount(0)
})

/** Where the texts that describe a field are drawn, in the order they are read. */
function describedBy(page: Page, ids: string) {
  return Promise.all(ids.split(' ').map((id) => boxOf(page.locator(`[id="${id}"]`))))
}
