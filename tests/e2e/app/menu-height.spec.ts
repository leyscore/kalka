import { expect, test } from '@playwright/test'

import { useEditor } from '#tests/helpers/editor/session'
import { openAppMenu } from '#tests/helpers/menu'

const editor = useEditor()

test('a menu taller than the window scrolls to its last items', async () => {
  const { page } = editor
  await page.setViewportSize({ width: 1280, height: 600 })
  const menu = await openAppMenu(page, 'Object')
  const last = menu.getByRole('menuitem').last()
  await expect(last).not.toBeInViewport()
  await last.scrollIntoViewIfNeeded()
  await expect(last).toBeInViewport({ ratio: 1 })
})
