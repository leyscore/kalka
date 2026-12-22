import { expect, test } from '#tests/helpers/editor/settings'

test('a key the browser can no longer read marks its model, not all of Settings', async ({
  page,
  settings
}) => {
  const saved = page.getByTestId('settings-model-list').locator('[data-model-id]').first()
  await settings.open('Models')
  await saved.click()
  await settings.pick(page.getByTestId('settings-model-provider'), 'OpenRouter')
  await settings.modelKey.fill('sk-or-unreadable')
  await settings.button('Save model').click()
  await expect(saved).toContainText('Connected')

  // Browser data that comes from an older session no longer decrypts.
  await page.addInitScript(() => {
    crypto.subtle.decrypt = () => Promise.reject(new DOMException('', 'OperationError'))
  })
  await settings.comeBack('Models')

  await expect(saved).toContainText('Unavailable')
  await expect(page.getByText('Browser credential operation failed')).toHaveCount(0)
})
