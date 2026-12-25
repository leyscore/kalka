import { expect, test, type Page } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'

/**
 * A project begun from Home: its brief, then its pages with their sections. The Project panel
 * keeps both, changes them, and puts a page of the plan on the canvas as an empty screen.
 */

function plan(page: Page) {
  return page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Store not available')
    const memory = store.graph.getNode(store.graph.rootId)?.projectMemory
    return {
      kind: memory?.kind,
      about: memory?.brief.about,
      pages: memory?.pages.map(({ name, sections }) => [name, ...sections.map((it) => it.name)])
    }
  })
}

test('a project begins with its brief and its pages, then a page becomes a screen', async ({
  page
}) => {
  await page.goto('/?recent-files')
  await page.getByTestId('home-new-project').click()
  const dialog = page.getByTestId('new-project')
  await dialog.getByLabel('Name').fill('Wheelhouse')
  await dialog.getByRole('radio', { name: 'Online shop' }).click()
  await dialog.getByLabel('What it is').fill('A shop for bike parts')
  await dialog.getByLabel('Name').press('Enter')

  const rows = dialog.locator('[data-slot="project-page"]')
  await expect(rows).toHaveCount(4)
  await rows.nth(1).hover()
  await rows.nth(1).getByRole('button', { name: 'Remove page' }).click()
  await expect(rows).toHaveCount(3)
  await dialog.getByPlaceholder('Add a page').fill('Help')
  await dialog.getByPlaceholder('Add a page').press('Enter')
  await expect(rows).toHaveCount(4)
  await dialog.getByPlaceholder('Add a section').fill('Questions')
  await dialog.getByPlaceholder('Add a section').press('Enter')
  await dialog.getByRole('button', { name: 'Create project' }).click()

  await expect(dialog).toBeHidden()
  await new CanvasHelper(page).waitForInit()
  await expect
    .poll(async () => (await plan(page)).pages?.map(([name]) => name))
    .toEqual(['Home', 'Product', 'Cart', 'Help'])
  expect(await plan(page)).toMatchObject({ kind: 'shop', about: 'A shop for bike parts' })
  expect((await plan(page)).pages?.at(-1)).toEqual(['Help', 'Questions'])
  await expect(page.getByRole('tab', { name: 'Wheelhouse' })).toBeVisible()

  const help = page.getByTestId('project-pages').locator('[data-slot="project-page"]').last()
  await help.hover()
  await help.getByRole('button', { name: 'Add an empty screen' }).click()
  await expect(help.getByRole('button', { name: 'Show on the canvas' })).toBeAttached()
  const screens = await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const canvas = store?.graph.getPages()[0]
    if (!store || !canvas) throw new Error('No canvas')
    return store.graph
      .getChildren(canvas.id)
      .map(({ id, name }) => [name, ...store.graph.getChildren(id).map((part) => part.name)])
  })
  expect(screens).toEqual([['Help', 'Questions']])
})

test('closing the dialog keeps what was typed', async ({ page }) => {
  await page.goto('/?recent-files')
  await page.getByTestId('home-new-project').click()
  const dialog = page.getByTestId('new-project')
  await dialog.getByLabel('Name').fill('Wheelhouse')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await page.getByTestId('home-new-project').click()
  await expect(dialog.getByLabel('Name')).toHaveValue('Wheelhouse')
})
