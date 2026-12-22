import { expect, type Page } from '@playwright/test'

/**
 * Opens a menu of the logo's menu, such as File. Any menu closed just before has to be out of the
 * page first: while it fades it would close this one.
 */
export async function openAppMenu(page: Page, name: string) {
  await expect(page.getByRole('menu')).toHaveCount(0)
  await page.getByTestId('app-menu-trigger').click()
  await page.getByTestId('app-menu').getByRole('menuitem', { name, exact: true }).click()
  const menu = page.getByRole('menu', { name })
  await expect(menu).toBeVisible()
  return menu
}
