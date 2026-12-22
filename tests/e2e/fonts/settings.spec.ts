import { expect, test, type Page } from '@playwright/test'

import { openEditor } from '#tests/helpers/editor/session'
import { textLayer } from '#tests/helpers/editor/text'

const MISSING = 'Missing Test Sans'

/** Opens the app on a text whose font nobody has. */
async function openOnMissingFont(page: Page) {
  const editor = await openEditor(page, '/')
  const { Sample: text } = await editor.arrange([
    textLayer('Font settings', { name: 'Sample', fontFamily: MISSING })
  ])
  return { editor, text }
}

test('a missing font is told on the text and over the canvas, down to the layer', async ({
  page
}) => {
  const { editor, text } = await openOnMissingFont(page)
  const notice = page.getByTestId('font-status-banner')
  await expect(notice).toContainText('1 font face is missing or replaced')
  await page.getByTestId('font-status-toggle').click()
  await expect(page.getByTestId('font-status-issue')).toContainText(`${MISSING} Regular → Inter`)

  await page.getByTestId('font-status-select').click()
  await expect.poll(() => editor.selection()).toEqual([text])
  await expect(notice).toBeVisible()
  await expect(
    page
      .getByRole('region', { name: 'Typography' })
      .getByRole('img', { name: new RegExp(`Missing font: ${MISSING}`) })
  ).toBeVisible()
})

test('in a browser, the font settings choose who is asked for fonts, and keep no cache', async ({
  page
}) => {
  const { editor, text } = await openOnMissingFont(page)
  await editor.select(text)
  const button = page.getByRole('button', { name: 'Font settings' })
  const hint = page.locator('[role=tooltip]').filter({ hasText: 'Font settings' })
  const part = (name: string) => page.getByTestId(`font-settings-${name}`)
  await button.hover()
  await expect(hint).toBeVisible()
  await button.click()
  await expect(hint).toHaveCount(0)

  await expect(part('panel')).toContainText('Which fonts the browser may use from your computer')
  await expect(part('request-access')).toBeVisible()
  const asked = { google: true, fontsource: true, bunny: false, fontshare: false }
  for (const [provider, checked] of Object.entries(asked)) {
    await expect(part(`provider-${provider}`)).toBeChecked({ checked })
  }

  // Online fonts are turned off and on as a whole.
  const online = part('toggle-online-fonts')
  await expect(online).toHaveText('Disable')
  await online.click()
  await expect(online).toHaveText('Enable')
  await expect(part('provider-google')).toBeDisabled()
  await online.click()
  await expect(online).toHaveText('Disable')
  await expect(part('provider-google')).toBeEnabled()

  // Only the desktop app keeps fonts on disk.
  for (const action of ['download-fallbacks', 'refresh-cache', 'clear-cache']) {
    await expect(part(action)).toHaveCount(0)
  }
  await expect(page.getByText('Get Arabic and CJK fallbacks now')).toHaveCount(0)

  await editor.press('Escape')
  await expect(part('panel')).toBeHidden()
  await expect(page.getByRole('region', { name: 'Typography' })).toBeVisible()
})
