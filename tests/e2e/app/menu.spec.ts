import { expect, test } from '@playwright/test'

import { OpenDocuments } from '#tests/helpers/editor/documents'
import { boxOf, openEditor, useEditor } from '#tests/helpers/editor/session'
import { openAppMenu } from '#tests/helpers/menu'

const MENUS = {
  File: ['Open…', 'Open shared storage…', 'Save', 'Save as…'],
  Edit: ['Undo', 'Redo', 'Duplicate', 'Delete', 'Select all'],
  View: ['Zoom to fit', 'Zoom in', 'Zoom out'],
  Object: ['Group selection', 'Ungroup', 'Create component', 'Bring to front', 'Send to back']
}

test.describe('the menus of a document', () => {
  const editor = useEditor('/')

  /** Picks an entry of a menu, whose name its shortcut follows. */
  async function pick(menu: keyof typeof MENUS, entry: string) {
    const list = await openAppMenu(editor.page, menu)
    await list.getByRole('menuitem', { name: new RegExp(`^${entry}`) }).click()
    await editor.waitForStillView()
  }

  test('the logo opens every menu of the app, in order', async () => {
    await editor.page.getByTestId('app-menu-trigger').click()
    await expect(editor.page.getByTestId('app-menu').getByRole('menuitem')).toHaveText([
      'File',
      'Edit',
      'View',
      'Object',
      'Vector',
      'Text',
      'Arrange'
    ])
  })

  for (const [name, entries] of Object.entries(MENUS)) {
    test(`the ${name} menu lists its commands`, async () => {
      const list = await openAppMenu(editor.page, name)
      const labels = await list.getByRole('menuitem').allInnerTexts()
      const names = labels.map((label) => label.split('\n')[0].trim())
      expect(names).toEqual(expect.arrayContaining(entries))
    })
  }

  test('Move to page is disabled without a selection', async () => {
    await editor.page.evaluate(() => window.kalka?.getStore?.()?.graph.addPage('Second page'))
    const moveToPage = editor.page.getByRole('menuitem', { name: 'Move to page' })
    await openAppMenu(editor.page, 'Object')
    await expect(moveToPage).toBeDisabled()
    await editor.press('Escape', 'Escape')

    await editor.draw('r', 200, 200, 100, 100)
    await openAppMenu(editor.page, 'Object')
    await expect(moveToPage).toBeEnabled()
  })

  test('the Edit menu takes a drawn shape back, then brings it again', async () => {
    const { id } = await editor.draw('r', 200, 200, 100, 100)

    await pick('Edit', 'Undo')
    expect(await editor.layers()).toEqual([])
    expect(await editor.selection()).toEqual([])

    await pick('Edit', 'Redo')
    expect(await editor.layers()).toEqual([expect.objectContaining({ id, x: 200, width: 100 })])
  })

  test('the Edit menu duplicates the selected shape', async () => {
    const { id } = await editor.draw('r', 300, 300, 80, 80)
    await pick('Edit', 'Duplicate')

    const [original, copy, ...others] = await editor.layers()
    expect(others).toEqual([])
    expect(original.id).toBe(id)
    expect(copy).toMatchObject({ type: 'RECTANGLE', width: 80, height: 80 })
    expect(await editor.selection()).toEqual([copy.id])
  })

  test('the View menu zooms in, then fits the whole page again', async () => {
    await editor.arrange([
      { type: 'RECTANGLE', name: 'Wide', x: 0, y: 0, width: 3000, height: 1200 }
    ])
    await pick('View', 'Zoom in')
    expect((await editor.view()).zoom).toBeGreaterThan(1)

    await pick('View', 'Zoom to fit')
    expect((await editor.view()).zoom).toBeLessThan(1)
    const canvas = await boxOf(editor.canvas.canvas)
    const start = await editor.spot(0, 0)
    const end = await editor.spot(3000, 1200)
    expect(start.x).toBeGreaterThanOrEqual(canvas.x)
    expect(start.y).toBeGreaterThanOrEqual(canvas.y)
    expect(end.x).toBeLessThanOrEqual(canvas.x + canvas.width)
    expect(end.y).toBeLessThanOrEqual(canvas.y + canvas.height)
  })
})

test('the File menu leads to the shared storage of Home', async ({ page }) => {
  await openEditor(page, '/')
  const file = await openAppMenu(page, 'File')
  await file.getByRole('menuitem', { name: 'Open shared storage…' }).click()

  await expect(page).toHaveURL(/\/files\/storage/)
  await expect(new OpenDocuments(page).home).toBeVisible()
  await expect(page.getByTestId('home-files-heading')).toHaveText('Cloud storage')
})
