import { expect, test, type Page } from '@playwright/test'

import { placeInstance } from '#tests/helpers/editor/components'
import { place } from '#tests/helpers/editor/layout'
import { LibraryDesk } from '#tests/helpers/editor/libraries'
import { solidPaint } from '#tests/helpers/editor/paint'
import { openEditor, type EditorSession } from '#tests/helpers/editor/session'
import { textLayer } from '#tests/helpers/editor/text'

const LIBRARY = 'Manager E2E'

/** The team's library: a yellow Button and a Card, not published yet. */
async function openLibraryFile(page: Page) {
  const editor = await openEditor(page)
  const parts = await editor.arrange([
    {
      type: 'COMPONENT',
      name: 'Button',
      componentKey: 'button',
      ...place(0, 0, 80, 32),
      cornerRadius: 4,
      fills: [solidPaint(1, 0.8, 0.1)],
      holds: [textLayer('Old', place(16, 6, 48, 20))]
    },
    { type: 'COMPONENT', name: 'Card', componentKey: 'card', ...place(180, 0, 160, 100) }
  ])
  return { editor, desk: new LibraryDesk(editor), parts }
}

/** Makes both components bigger under a new name, and the button red with another label. */
async function redesign(editor: EditorSession, parts: Record<string, string>) {
  await editor.change(parts.Button, {
    name: 'Button updated',
    width: 144,
    height: 48,
    cornerRadius: 14,
    fills: [solidPaint(1, 0.25, 0.1)]
  })
  await editor.change(parts.Old, { text: 'New', x: 48, y: 14 })
  await editor.change(parts.Card, { name: 'Card updated', width: 240, height: 140 })
}

/**
 * A second file that uses both components, on its first page and on another. The library then
 * publishes its new Button, without the new Card, and the second file is opened again.
 */
async function openFileWithUpdates(page: Page) {
  const { editor, desk, parts } = await openLibraryFile(page)
  await desk.publishAs('manager-e2e', LIBRARY)
  await desk.startDocument()
  await desk.openManager()
  await desk.enable(LIBRARY)
  await desk.closeManager()
  await page.getByRole('button', { name: 'List view' }).click()
  await desk.insert(desk.assets('Button'))
  const { id: button, componentId: oldButton } = await editor.selected()
  await desk.insert(desk.assets('Card'))
  const { componentId: oldCard } = await editor.selected()
  if (!oldButton || !oldCard) throw new Error('What was inserted is not an instance')
  const second = await page.evaluate(() => window.kalka?.getStore?.()?.graph.addPage('Second').id)
  const buttonOnSecond = await placeInstance(editor, oldButton, { x: 0, y: 0 }, second)
  await placeInstance(editor, oldCard, { x: 200, y: 0 }, second)

  const tabs = page.getByTestId('tabbar-tab')
  await tabs.nth(0).click()
  await expect.poll(() => editor.layers().then(([first]) => first.id)).toBe(parts.Button)
  await redesign(editor, parts)
  await desk.openPublish()
  await desk.publishDialog.getByLabel('Card updated').click()
  await desk.confirmPublish()
  await desk.closeManager()
  await tabs.nth(1).click()
  await expect.poll(() => editor.layers().then(([first]) => first.id)).toBe(button)
  return { editor, desk, buttons: [button, buttonOnSecond], oldButton }
}

test('publishing lets one pick the changes that go out, and keeps the others for later', async ({
  page
}) => {
  const { editor, desk, parts } = await openLibraryFile(page)
  const { publishDialog: dialog } = desk
  await desk.openPublish()
  await dialog.getByLabel('Library ID').fill('manager-e2e')
  await dialog.getByLabel('Library name').fill(LIBRARY)
  await expect(dialog.getByText('Changes', { exact: true })).toBeVisible()
  await expect(dialog.getByLabel('Button')).toBeChecked()
  await expect(dialog.getByLabel('Card')).toBeChecked()
  await desk.confirmPublish()
  await desk.closeManager()

  await redesign(editor, parts)
  await desk.openPublish()
  await dialog.getByLabel('Revision description').fill('Wider button')
  // The library keeps the identity it was first published under.
  await expect(dialog.getByLabel('Library ID')).toBeDisabled()
  const button = dialog.getByLabel('Button updated')
  const card = dialog.getByLabel('Card updated')
  await expect(button).toBeChecked()
  await expect(card).toBeChecked()
  await expect(dialog).toHaveScreenshot('library-publish-changes.png', { animations: 'disabled' })

  // Ticking all the changes ticks only those the search shows.
  const search = dialog.getByPlaceholder('Search changes')
  await search.fill('Button')
  await expect(card).toHaveCount(0)
  await dialog.getByLabel('Changes').click()
  await search.fill('')
  await expect(button).not.toBeChecked()
  await expect(card).toBeChecked()

  await card.click()
  await expect(dialog.getByRole('button', { name: 'Publish library' })).toBeDisabled()
  await button.click()
  await desk.confirmPublish()
  await desk.closeManager()

  await desk.openPublish()
  await expect(card).toBeChecked()
  await expect(button).toHaveCount(0)
  editor.expectNoCrash()
})

test('library manager scopes populated updates and does not mutate on discovery', async ({
  page
}) => {
  const { editor, desk } = await openFileWithUpdates(page)
  const { manager } = desk
  const everyLayer = () =>
    page.evaluate(() => {
      const graph = window.kalka?.getStore?.()?.graph
      return [...(graph?.getAllNodes() ?? [])].map(({ id }) => id)
    })
  const before = await everyLayer()

  // Opening the file with updates waiting says so, with a Review that opens them.
  await expect(page.getByText('Library updates available', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Review', exact: true }).click()
  await expect(manager).toBeVisible()
  await desk.closeManager()

  await desk.showAssets()
  await page.getByRole('button', { name: 'Review library updates' }).click()
  await expect(manager.getByRole('tab', { name: /Updates/, selected: true })).toBeVisible()
  const update = manager.getByRole('button', { name: 'Button updated' })
  await expect(update).toBeVisible()
  await expect(manager.getByText('Card updated')).toHaveCount(0)

  const count = manager.getByTestId('library-update-instance-count')
  await expect(count).toHaveText('Instances: 1')
  await manager.getByRole('switch', { name: 'Include the updates of other pages' }).click()
  await expect(count).toHaveText('Instances: 2')
  expect(await everyLayer()).toEqual(before)

  await update.click()
  const review = page.getByTestId('library-update-review')
  await expect(review).toBeVisible()
  await editor.press('Escape')
  await expect(review).toBeHidden()
  editor.expectNoCrash()
})

test('an instance takes a library update alone, after a look at both versions', async ({
  page
}) => {
  const { editor, buttons, oldButton } = await openFileWithUpdates(page)
  const [first, second] = buttons
  await editor.select(first)
  const updateButton = page.getByRole('button', { name: 'Update selected instance' })
  const updateNow = page.getByTestId('instance-update-selected')
  await updateButton.click()
  await expect(updateNow).toBeVisible()
  await editor.press('Escape')
  await expect(updateNow).toBeHidden()

  const whereabouts = async () => ({
    pages: await editor.pages(),
    selection: await editor.selection(),
    view: await editor.view()
  })
  const origin = await whereabouts()
  await updateButton.click()
  await page.getByTestId('instance-review-update').click()
  const review = page.getByTestId('library-update-review')
  for (const side of ['Current', 'Updated']) {
    await expect(review.getByRole('heading', { name: side })).toBeVisible()
    await expect(review.getByRole('img', { name: side })).toBeVisible()
  }
  // It is about this instance alone, so there is no other to go to.
  for (const name of ['Previous instance', 'Next instance'])
    await expect(review.getByRole('button', { name })).toBeDisabled()
  await expect(review).toHaveScreenshot('library-update-side-by-side.png', {
    animations: 'disabled'
  })

  // Wherever the review went to show an instance, closing it comes back.
  const [, otherPage] = await editor.pages()
  await page.evaluate(async (id) => {
    const store = window.kalka?.getStore?.()
    await store?.switchPage(id)
    store?.clearSelection()
  }, otherPage.id)
  const elsewhere = { zoom: 0.5, panX: 120, panY: -80 }
  await editor.lookAt(elsewhere)
  await editor.press('Escape')
  await expect(review).toBeHidden()
  await expect.poll(whereabouts).toEqual(origin)

  // On the same page too, where no page switch brings the view back.
  await updateButton.click()
  await page.getByTestId('instance-review-update').click()
  await expect(review.getByRole('img', { name: 'Updated' })).toBeVisible()
  await editor.lookAt(elsewhere)
  await editor.press('Escape')
  await expect.poll(whereabouts).toEqual(origin)

  const mainOf = async (id: string) => (await editor.layer(id)).componentId
  await updateButton.click()
  await updateNow.click()
  await expect(updateButton).toBeHidden()
  const newButton = await mainOf(first)
  expect(newButton).not.toBe(oldButton)
  expect(await editor.layer(first)).toMatchObject({ width: 144, height: 48 })
  expect(await mainOf(second)).toBe(oldButton)
  await editor.select(second)
  await expect(updateButton).toBeVisible()

  await editor.press('Mod+z')
  await expect.poll(() => mainOf(first)).toBe(oldButton)
  await editor.press('Mod+Shift+z')
  await expect.poll(() => mainOf(first)).toBe(newButton)
  expect(await mainOf(second)).toBe(oldButton)
  editor.expectNoCrash()
})
