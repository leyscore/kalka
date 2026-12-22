import { expect, test, type Locator, type Page } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'
import { openAppMenu } from '#tests/helpers/menu'

/**
 * A field that opens to be typed in has the keyboard every time it opens, not only the first
 * time in a page's life, which is all the `autofocus` attribute gives.
 */

async function takesTheKeyboard(
  field: Locator,
  open: () => Promise<void>,
  close: () => Promise<void>
) {
  for (const time of ['first', 'second']) {
    await open()
    await expect(field, `opened a ${time} time`).toBeFocused()
    await close()
    await expect(field).toHaveCount(0)
  }
}

async function start(page: Page) {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
}

test('the fields of the Project panel are ready to type in', async ({ page }) => {
  await start(page)
  await page.getByTestId('left-panel-instructions-tab').click()

  const link = page.getByTestId('project-reference-input')
  await takesTheKeyboard(
    link,
    () => page.getByTestId('project-reference-add').click(),
    () => page.keyboard.press('Escape')
  )

  const addSkill = page.getByTestId('instructions-add-skill')
  await takesTheKeyboard(
    page.getByRole('textbox', { name: 'Add a skill' }),
    () => addSkill.click(),
    () => addSkill.click()
  )
})

test('a dialog opens on its field, with the value selected', async ({ page }) => {
  await start(page)
  await takesTheKeyboard(
    page.getByTestId('theme-name'),
    () => page.getByTestId('theme-create').click(),
    () => page.keyboard.press('Escape')
  )

  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Store not available')
    store.select([store.createShape('RECTANGLE', 100, 100, 80, 80)])
  })
  const distance = page.getByTestId('offset-path-distance')
  const menu = await openAppMenu(page, 'Vector')
  await menu.getByRole('menuitem', { name: /Offset path/ }).click()
  await expect(distance).toBeFocused()
  await page.keyboard.type('24')
  await expect(distance).toHaveValue('24')
})
