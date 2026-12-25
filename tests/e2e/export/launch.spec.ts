import { expect, test } from '@playwright/test'

import { place } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { useEditor } from '#tests/helpers/editor/session'
import { openAppMenu } from '#tests/helpers/menu'

const editor = useEditor('/?test&no-rulers')

const RED = solidPaint(1, 0, 0)

/** A site of two pages, the first with a red logo. */
const drawSite = () =>
  editor.arrange([
    {
      type: 'FRAME',
      name: 'Home',
      ...place(60, 160, 320, 400),
      fills: [solidPaint(1, 1, 1)],
      holds: [{ type: 'RECTANGLE', name: 'Logo', ...place(40, 40, 80, 80), fills: [RED] }]
    },
    { type: 'FRAME', name: 'Prices', ...place(420, 160, 320, 400), fills: [solidPaint(1, 1, 1)] }
  ])

async function openLaunch() {
  const menu = await openAppMenu(editor.page, 'File')
  await menu.getByRole('menuitem', { name: 'Prepare for launch…' }).click()
  const dialog = editor.page.getByRole('dialog', { name: 'Prepare for launch' })
  await expect(dialog.getByRole('navigation')).toBeVisible()
  return dialog
}

test('a page is told of as Google and shared links will show it, and undone', async () => {
  await drawSite()
  const dialog = await openLaunch()
  await dialog.getByLabel('Name').fill('Acme')
  await dialog.getByLabel('Address').fill('nowhere')
  await expect(dialog.getByText('Write the address of a site')).toBeVisible()
  await dialog.getByLabel('Address').fill('acme.com')
  await dialog.getByRole('button', { name: /^Prices/ }).click()

  const result = dialog.getByRole('figure', { name: 'On Google' })
  await expect(dialog.getByLabel('Title')).toHaveAttribute('placeholder', 'Prices | Acme')
  await expect(result).toContainText('https://acme.com › prices')
  await dialog.getByLabel('Title').fill('What a bike costs')
  await expect(dialog.getByRole('img', { name: 'To complete' })).toHaveCount(2)
  await dialog.getByLabel('Description').fill('One price for every repair.')
  await editor.page.keyboard.press('Enter')
  await expect(dialog.getByRole('img', { name: 'To complete' })).toHaveCount(1)
  const link = dialog.getByRole('figure', { name: 'In a shared link' })
  await expect(link).toContainText('What a bike costs')
  await expect(link).toContainText('One price for every repair.')
  await expect(link.locator('img')).toHaveJSProperty('naturalWidth', 1200)

  await editor.page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await editor.page.evaluate(() => window.kalka?.getStore?.().undoAction())
  const again = await openLaunch()
  await expect(again.getByLabel('Description')).toHaveValue('')
  await expect(again.getByLabel('Title')).toHaveValue('What a bike costs')
})

test('the icon of the tab is a layer picked on the canvas', async () => {
  const { Logo } = await drawSite()
  const dialog = await openLaunch()
  await dialog.getByRole('button', { name: 'Site', exact: true }).click()
  await dialog
    .getByRole('group', { name: 'Tab icon' })
    .getByRole('button', { name: 'Choose on the canvas' })
    .click()
  await expect(dialog).toBeHidden()
  const use = editor.page.getByRole('button', { name: 'Use this layer' })
  await expect(use).toBeDisabled()
  await editor.page.evaluate((id) => window.kalka?.getStore?.().select([id]), Logo)
  await use.click()
  await expect(dialog.getByRole('group', { name: 'Tab icon' })).toContainText('Logo')
  await expect(
    dialog.getByRole('figure', { name: 'In the browser tab' }).locator('img')
  ).toHaveJSProperty('naturalWidth', 64)
})
