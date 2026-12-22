import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { openAppMenu } from '#tests/helpers/menu'

const editor = useEditorSetup()

/** A small laptop at 150 % scaling, shorter than the longest menus. */
const SMALL_WINDOW = { width: 1280, height: 560 }

test.beforeAll(async () => {
  await editor.page.setViewportSize(SMALL_WINDOW)
})

test.afterEach(async () => {
  await editor.page.keyboard.press('Escape')
  await editor.page.keyboard.press('Escape')
  await expect(editor.page.getByRole('menu')).toHaveCount(0)
})

for (const name of ['View', 'Object']) {
  test(`the ${name} menu stays in a short window and scrolls to its last entry`, async () => {
    const menu = await openAppMenu(editor.page, name)
    const last = menu.getByRole('menuitem').last()
    await expect(menu).toBeInViewport({ ratio: 1 })
    await expect(last).not.toBeInViewport()

    await menu.hover()
    await editor.page.mouse.wheel(0, 2000)
    await expect(last).toBeInViewport({ ratio: 1 })
  })
}

test('the arrow keys reach the last entry of a menu taller than the window', async () => {
  const menu = await openAppMenu(editor.page, 'View')
  await menu.getByRole('menuitem').first().hover()
  await editor.page.keyboard.press('End')
  const last = menu.getByRole('menuitem').last()
  await expect(last).toBeFocused()
  await expect(last).toBeInViewport({ ratio: 1 })
})

test('the right-click menu of a layer stays in a short window and scrolls', async () => {
  await editor.canvas.drawRect(100, 100, 100, 80)
  const box = await editor.canvas.canvas.boundingBox()
  if (!box) throw new Error('The canvas is not laid out')
  await editor.page.mouse.click(box.x + 150, box.y + 140, { button: 'right' })

  const menu = editor.page.getByRole('menu')
  await expect(menu).toBeInViewport({ ratio: 1 })
  await menu.hover()
  await editor.page.mouse.wheel(0, 2000)
  await expect(menu.getByRole('menuitem').last()).toBeInViewport({ ratio: 1 })
})
