import { expect, test, type Locator } from '@playwright/test'

import { useEditor } from '#tests/helpers/editor/session'
import { openAppMenu } from '#tests/helpers/menu'

const editor = useEditor()

/** A small laptop at 150 % scaling, shorter than the longest menus. */
test.beforeAll(() => editor.page.setViewportSize({ width: 1280, height: 560 }))

const lastEntry = (menu: Locator) => menu.getByRole('menuitem').last()

/** The menu is whole on screen, and the wheel brings its last entry into it. */
async function expectReachable(menu: Locator) {
  await expect(menu).toBeInViewport({ ratio: 1 })
  await menu.hover()
  await editor.page.mouse.wheel(0, 2000)
  await expect(lastEntry(menu)).toBeInViewport({ ratio: 1 })
}

for (const name of ['View', 'Object']) {
  test(`the ${name} menu stays in a short window and scrolls to its last entry`, async () => {
    const menu = await openAppMenu(editor.page, name)
    await expect(lastEntry(menu)).not.toBeInViewport()
    await expectReachable(menu)
  })
}

test('the End key reaches the last entry of a menu taller than the window', async () => {
  const menu = await openAppMenu(editor.page, 'View')
  await menu.getByRole('menuitem').first().hover()
  await editor.press('End')
  await expect(lastEntry(menu)).toBeFocused()
  await expect(lastEntry(menu)).toBeInViewport({ ratio: 1 })
})

test('the right-click menu of a layer stays in a short window and scrolls', async () => {
  await editor.draw('r', 100, 100, 100, 80)
  await editor.click(150, 140, 'right')
  await expectReachable(editor.page.getByRole('menu'))
})
