import { expect, test } from '@playwright/test'

import { openEditor } from '#tests/helpers/open-editor'

test('mobile file menu opens with the keyboard and returns focus on Escape', async ({ page }) => {
  const canvas = await openEditor(page, 'phone')
  const file = page.getByRole('button', { name: 'File', exact: true })

  await file.focus()
  await file.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'New', exact: true })).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(file).toBeFocused()
  await expect(page.getByRole('menu')).toHaveCount(0)
  canvas.assertNoErrors()
})
