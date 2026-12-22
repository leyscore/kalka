import { expect, test } from '@playwright/test'

import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/')

const rows = () => editor.page.getByTestId('pages-row')
const names = async () => (await editor.pages()).map((page) => page.name)
const openPage = async () => (await editor.pages()).find((page) => page.open)?.name

/** Adds pages from the panel and names the document's pages, the last one being open. */
async function writePages(...titles: string[]) {
  for (let count = 1; count < titles.length; count++) {
    await editor.page.getByTestId('pages-add').click()
    await expect(rows()).toHaveCount(count + 1)
  }
  await editor.page.evaluate((all) => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('No open document')
    store.graph.getPages().forEach((page, index) => store.renamePage(page.id, all[index]))
  }, titles)
  await expect(rows()).toHaveText(titles)
}

async function openRowMenu(title: string) {
  await rows().filter({ hasText: title }).click({ button: 'right' })
  return editor.page.getByTestId('pages-context-delete')
}

test('a document starts with one page, named in the panel', async () => {
  await expect(editor.page.getByTestId('pages-panel')).toBeVisible()
  await expect(rows()).toHaveText(['Page 1'])
  expect(await editor.pages()).toMatchObject([{ name: 'Page 1', open: true }])
})

test('an added page opens empty and keeps what is drawn on it to itself', async () => {
  await editor.page.getByTestId('pages-add').click()
  await expect(rows()).toHaveCount(2)
  expect((await editor.pages()).map((page) => page.open)).toEqual([false, true])
  expect(await editor.layers()).toEqual([])

  const drawn = await editor.draw('r', 300, 200, 80, 60)
  await rows().first().click()
  await expect.poll(openPage).toBe('Page 1')
  expect(await editor.layers()).toEqual([])

  await rows().nth(1).click()
  await expect.poll(async () => (await editor.layers()).map(({ id }) => id)).toEqual([drawn.id])
})

test('delete current page switches to adjacent', async () => {
  await writePages('Home', 'Pricing', 'Contact')
  await (await openRowMenu('Contact')).click()
  await expect(rows()).toHaveText(['Home', 'Pricing'])
  expect(await openPage()).toBe('Pricing')
})

test('page context menu deletes a page', async () => {
  await writePages('Home', 'Pricing', 'Contact')
  await (await openRowMenu('Pricing')).click()
  await expect(rows()).toHaveText(['Home', 'Contact'])
  expect(await openPage()).toBe('Contact')
})

test('cannot delete the last page', async () => {
  await expect(await openRowMenu('Page 1')).toHaveAttribute('data-disabled', '')
  await editor.press('Escape')

  // Nor through a command that does not look at the menu.
  await editor.page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    store?.deletePage(store.state.currentPageId)
  })
  expect(await names()).toEqual(['Page 1'])
})

test('double-click page to rename', async () => {
  await rows().getByTestId('pages-item').dblclick()
  await expect(editor.page.getByTestId('pages-item-input')).toBeFocused()
  // Typed straight after the double-click, as a person does: the field has the keys.
  await editor.page.keyboard.type('My Page')
  await editor.press('Enter')
  await expect(rows()).toHaveText(['My Page'])
  expect(await names()).toEqual(['My Page'])
})

test('clicking outside page rename input commits', async () => {
  await rows().getByTestId('pages-item').dblclick()
  const field = editor.page.getByTestId('pages-item-input')
  await field.fill('Outside Click Page')
  await editor.page.getByTestId('pages-header').click()
  await expect(field).toBeHidden()
  expect(await names()).toEqual(['Outside Click Page'])
})

test('dragging a page row reorders pages', async () => {
  await writePages('First', 'Second', 'Third')
  await rows().nth(1).click()
  await expect.poll(openPage).toBe('Second')

  // Dropped on the lower half of the last row, so after it.
  await rows()
    .first()
    .dragTo(rows().last(), { targetPosition: { x: 12, y: 18 } })
  await expect.poll(names).toEqual(['Second', 'Third', 'First'])
  expect(await openPage()).toBe('Second')
})
