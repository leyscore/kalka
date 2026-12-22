import { expect, test } from '@playwright/test'

import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor()

test('publishing again right away keeps the library and has nothing new to send', async () => {
  const { page } = editor
  await editor.arrange([{ type: 'COMPONENT', name: 'Button', width: 80, height: 32 }])
  await page.getByTestId('left-panel-assets-tab').click()
  await page.getByRole('button', { name: 'Manage libraries' }).click()
  const open = page.getByRole('button', { name: 'Publish library' })
  await open.click()
  const dialog = page.getByRole('dialog').filter({ hasText: 'Publish library' })
  await dialog.getByLabel('Library ID').fill('publish-again')
  await dialog.getByLabel('Library name').fill('Publish again')
  await dialog.getByRole('button', { name: 'Publish library' }).click()
  await expect(dialog.getByLabel('Library ID')).toBeHidden()

  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Manage libraries' }).click()
  await open.click()
  await expect(dialog.getByLabel('Library ID')).toHaveValue('publish-again')
  await expect(dialog.getByLabel('Library ID')).toBeDisabled()
  await expect(dialog.getByText('No asset changes')).toBeVisible()
})
