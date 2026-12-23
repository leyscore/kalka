import { expect, test, type Locator } from '@playwright/test'

import { openEditor } from '#tests/helpers/open-editor'

/**
 * What the pointer or the keyboard is on lights up in place: nothing travels from one item to the
 * next. Only a choice, such as the active tool, has a pill that moves.
 */

const background = (item: Locator) =>
  item.evaluate((element) => getComputedStyle(element).backgroundColor)

const CLEAR = 'rgba(0, 0, 0, 0)'

test('a toolbar button lights up under the pointer, and only that one', async ({ page }) => {
  await openEditor(page)
  const toolbar = page.getByTestId('toolbar')
  const resting = toolbar.locator('button[aria-pressed="false"]')
  const [first, second] = [resting.nth(0), resting.nth(1)]

  await first.hover()
  await expect.poll(() => background(first)).not.toBe(CLEAR)
  await second.hover()
  await expect.poll(() => background(second)).not.toBe(CLEAR)
  await expect.poll(() => background(first)).toBe(CLEAR)
  // The active tool's pill is the only one there, and the pointer leaves it where it was.
  await expect(toolbar.locator('[data-glide-pill]')).toHaveCount(1)
})

test('a menu lights up the item the pointer or the arrow keys are on', async ({ page }) => {
  const canvas = await openEditor(page)
  await canvas.drawRect(200, 200, 160, 120)
  await canvas.canvas.click({ button: 'right', position: { x: 280, y: 260 } })
  const menu = page.getByTestId('context-with-ai').locator('xpath=ancestor::*[@role="menu"]')
  const items = menu.locator('[role="menuitem"]:not([data-disabled])')

  await items.nth(1).hover()
  await expect.poll(() => background(items.nth(1))).not.toBe(CLEAR)
  await expect.poll(() => background(items.nth(0))).toBe(CLEAR)
  await page.keyboard.press('ArrowUp')
  await expect.poll(() => background(items.nth(0))).not.toBe(CLEAR)
  await expect(menu.locator('[data-glide-pill]')).toHaveCount(0)
})
