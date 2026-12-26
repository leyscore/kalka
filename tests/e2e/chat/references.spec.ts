import { test, expect } from '#tests/helpers/chat/fixture'

test('a website and a library are added from the Attach menu', async ({
  configuredChat: chat,
  page
}) => {
  await chat.input.fill('In the spirit of')
  await page.getByTestId('chat-attach').click()
  const menu = page.getByTestId('chat-attach-menu')
  await menu.getByRole('button', { name: 'A website, by its link' }).click()
  const address = menu.getByRole('textbox', { name: 'Website address' })
  await address.fill('not a site')
  await address.press('Enter')
  await expect(menu.getByRole('alert')).toBeVisible()
  await address.fill('example.com')
  await address.press('Enter')
  await expect(menu).toBeHidden()
  await expect(chat.input).toHaveValue('In the spirit of https://example.com/')

  await page.getByTestId('chat-attach').click()
  await menu.getByRole('button', { name: 'Connect: Inspo' }).click()
  const inspo = menu.getByRole('switch', { name: 'Inspo' })
  await expect(inspo).toBeChecked()
  await inspo.click()
  await expect(inspo).not.toBeChecked()
})

test('Settings shows the libraries and opens their connection', async ({
  configuredChat: chat,
  page
}) => {
  void chat
  await page.goto('/settings/mcp')
  const references = page.getByTestId('settings-mcp-references')
  await references.getByRole('button', { name: 'Connect: Inspo' }).click()
  await expect(references.getByRole('switch', { name: 'Inspo' })).toBeChecked()
  // Among the libraries only: the other services stay a list of their own.
  await expect(page.locator('[data-mcp-connections]')).not.toContainText('Inspo')
  await references.getByRole('button', { name: 'Inspo: connection' }).click()
  await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Inspo')
})

test('the offer of libraries is one line in the chat, closed for good', async ({ draw, page }) => {
  await page.evaluate(() => {
    const key = 'kalka:reference-libraries-dismissed'
    // oxlint-disable-next-line kalka/no-direct-storage-access -- Takes back what the fixture seeds.
    const storageArea = localStorage
    storageArea.setItem(key, 'false')
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: 'false', storageArea }))
  })
  const offer = page.getByTestId('chat-libraries-offer')
  await expect(offer).toBeHidden()

  await draw({
    jsx: '<Frame name="Card" w={280} h={180}><Text size={24}>Hello</Text></Frame>',
    holdAfter: ['>Hello']
  })
  await expect(offer).toBeVisible()
  await offer.getByRole('button', { name: 'Connect a reference library' }).click()
  await expect(page.getByTestId('settings-mcp-references')).toBeVisible()
  await page.goBack()

  await offer.getByRole('button', { name: 'Close' }).click()
  await expect(offer).toBeHidden()
})
