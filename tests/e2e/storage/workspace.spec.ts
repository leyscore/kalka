import { readFile } from 'node:fs/promises'

import type { Page } from '@playwright/test'

import { Bucket } from '#tests/helpers/editor/bucket'
import { openEditor } from '#tests/helpers/editor/session'
import { expect, SettingsDesk, test } from '#tests/helpers/editor/settings'
import { openAppMenu } from '#tests/helpers/menu'
import { testPath } from '#tests/helpers/paths'

const home = (page: Page) => page.getByTestId('recent-files-home')

/** Goes to the page of the shared storage by its address, and to Settings from there. */
async function openStorageHome(page: Page): Promise<SettingsDesk> {
  const settings = new SettingsDesk(await openEditor(page, '/storage?test'))
  await settings.editor.press('Mod+n')
  await expect(home(page)).toBeVisible()
  return settings
}

async function goToSettings(settings: SettingsDesk): Promise<void> {
  await settings.page.getByRole('button', { name: 'Settings' }).last().click()
  await settings.turnTo('Shared storage')
}

async function pickFromFileMenu(page: Page, name: string): Promise<void> {
  await (await openAppMenu(page, 'File')).getByRole('menuitem', { name }).click()
}

test('designs in the shared storage show their picture before they are downloaded', async ({
  page
}) => {
  const bucket = new Bucket()
  bucket.hold('remote-1', 'Remote design', await readFile(testPath('fixtures/gold-preview.fig')))
  await bucket.serve(page)
  const settings = await openStorageHome(page)
  await goToSettings(settings)
  await bucket.connect(settings)
  await page.getByTestId('settings-storage-open-workspace').click()
  await expect(home(page)).toBeVisible()

  // A picture takes three small reads of the file: its end, the list of its parts, the picture.
  const design = page.getByRole('button', { name: /Remote design/ })
  await expect(design.locator('img')).toBeVisible()
  await expect(design.locator('img')).toHaveAttribute('src', /^blob:/)
  expect(bucket.read('part')).toBe(3)
  expect(bucket.read('whole')).toBe(0)

  await design.click()
  await expect(page).toHaveURL(/\/$/)
  await settings.editor.canvas.waitForInit()
  await expect(page.getByTestId('tabbar-tab').filter({ hasText: 'Remote design' })).toBeVisible()
  expect(bucket.read('whole')).toBe(1)
})

test('without a shared storage, its page says to set one up in Settings', async ({ page }) => {
  const settings = await openStorageHome(page)
  await expect(page.getByTestId('home-files-heading')).toHaveText('Cloud storage')
  await expect(page.getByText('This workspace needs a storage. Set one up first.')).toBeVisible()

  await goToSettings(settings)
  await expect(page.getByTestId('settings-storage-panel')).toBeVisible()
})

test('a document is saved to the shared storage, and found again there', async ({
  page,
  settings
}) => {
  const bucket = new Bucket()
  await bucket.serve(page)
  const saved = () =>
    Array.from(bucket.files.keys())
      .filter((key) => key.includes('/canvases/'))
      .sort((one, other) => one.localeCompare(other))

  // Until there is a storage, saving to it leads to where it is set up.
  await pickFromFileMenu(page, 'Save to shared storage…')
  await expect(page.getByTestId('settings-storage-panel')).toBeVisible()
  expect(saved()).toEqual([])
  await bucket.connect(settings)
  await settings.leave()

  await pickFromFileMenu(page, 'Save to shared storage…')
  await expect.poll(() => saved().length).toBe(2)
  const [document, about] = saved()
  expect(document).toMatch(/^kalka_storage\/canvases\/[^/]+\.fig$/)
  expect(about).toBe(document.replace(/\.fig$/, '.meta.json'))
  // A .fig is a zip archive, which starts with these letters.
  expect(bucket.files.get(document)?.toString('latin1', 0, 4)).toBe('PK\u0003\u0004')

  await pickFromFileMenu(page, 'Open shared storage…')
  await expect(home(page)).toBeVisible()
  await expect(page.getByRole('button', { name: /^Untitled/ }).first()).toBeVisible()
})
