import { expect, test } from '@playwright/test'

import { DesignPanel } from '#tests/helpers/editor/design-panel'
import { IconPicker, IconRequests, insertIcon } from '#tests/helpers/editor/icon-picker'
import { pickMoreTool } from '#tests/helpers/editor/more-tools'
import { openEditor, useEditor } from '#tests/helpers/editor/session'
import { openAppMenu } from '#tests/helpers/menu'

const editor = useEditor('/')
const panel = new DesignPanel(editor)
const requests = new IconRequests()

test.beforeAll(() => requests.answer(editor.page))
test.beforeEach(() => requests.forget())

async function openPicker() {
  await pickMoreTool(editor.page, 'insert-icon')
  const picker = new IconPicker(editor.page, 'Insert icon')
  await expect(picker.dialog).toBeVisible()
  return picker
}

/** The color of the artwork inside the selected icon. */
async function glyphColor() {
  const icon = await editor.selected()
  const [paint] = (await editor.layer(icon.childIds[0])).fills
  return paint.color
}

test('an icon is searched, downloaded once and placed selected, in one step', async ({ page }) => {
  const fresh = await openEditor(page, '/')
  const asked = await new IconRequests().answer(page)
  await insertIcon(page, 'square')

  const icon = await fresh.selected()
  expect(icon).toMatchObject({ type: 'FRAME', name: 'square', width: 24 })
  expect(icon.childIds).toHaveLength(1)
  // The previews of the search and the icon placed share one download.
  expect(asked).toMatchObject({ searches: [null], downloads: 1 })

  await fresh.canvas.undo()
  expect(await fresh.layers()).toEqual([])
})

test('Insert Icon… is in the Object menu too', async () => {
  const menu = await openAppMenu(editor.page, 'Object')
  await menu.getByRole('menuitem', { name: 'Insert Icon…' }).click()
  await new IconPicker(editor.page, 'Insert icon').pick('ring')
  expect((await editor.selected()).name).toBe('ring')
})

test('swapping changes the artwork where it stands', async () => {
  await insertIcon(editor.page, 'square')
  const { id, x, y, childIds } = await editor.selected()

  await panel.section('Icon').getByRole('button', { name: 'Swap icon' }).click()
  await new IconPicker(editor.page, 'Swap icon').pick('ring')
  await expect(panel.field('icon-name')).toContainText('ring')
  const swapped = await editor.selected()
  expect(swapped).toMatchObject({ id, x, y, name: 'ring' })
  expect(swapped.childIds).not.toEqual(childIds)

  await editor.canvas.undo()
  await expect(panel.field('icon-name')).toContainText('square')
})

test('the color of the Icon section paints the artwork', async () => {
  await insertIcon(editor.page, 'square')
  const hex = panel.field('icon-color').getByTestId('color-hex-input')
  await hex.fill('FF0000')
  await hex.press('Enter')
  await expect.poll(glyphColor).toMatchObject({ r: 1, g: 0, b: 0 })

  // In a field, undo is about its text.
  await hex.blur()
  await editor.canvas.undo()
  await expect.poll(glyphColor).toMatchObject({ r: 0, g: 0, b: 0 })
})

test('a set is browsed without searching, then searched alone', async () => {
  const picker = await openPicker()
  await picker.dialog.getByRole('button', { name: 'Icon set' }).click()
  await editor.page.getByRole('option', { name: /Test Icons/ }).click()
  // An icon used lately is listed ahead of its set, and not a second time in it.
  await expect(picker.icons).toHaveCount(2)
  expect(requests.searches).toEqual([])

  await picker.search('shape')
  await expect.poll(() => requests.searches).toEqual(['test'])
  await expect(picker.icons).toHaveCount(2)
  await picker.dismiss()
})

test('the picker opens on the icons of the file, then on the ones used lately', async () => {
  await insertIcon(editor.page, 'square')
  let picker = await openPicker()
  await expect(picker.icon('square', 'In this file')).toBeVisible()
  await picker.dismiss()

  await editor.canvas.clearCanvas()
  expect(await editor.layers()).toEqual([])
  picker = await openPicker()
  await expect(picker.icon('square', 'Recent')).toBeVisible()
  await expect(picker.icon('square', 'In this file')).toHaveCount(0)
  await picker.dismiss()
})

test('an icon edited by hand is not replaced without asking, and can be reset or detached', async () => {
  await insertIcon(editor.page, 'square')
  const icon = await editor.selected()
  const row = (name: string) =>
    editor.page.locator('[data-node-id]').filter({ hasText: name }).first()
  await row('square').locator('[data-slot="disclosure"]').click()
  await row('path').click()
  await expect.poll(editor.selection).toEqual(icon.childIds)
  await panel.typeNumber('Rotation', '15')
  // The field counts counterclockwise, the document clockwise.
  await expect.poll(async () => (await editor.selected()).rotation).toBe(-15)
  await row('square').click()
  await expect(panel.field('icon-modified')).toBeVisible()

  const section = panel.section('Icon')
  await section.getByRole('button', { name: 'Swap icon' }).click()
  const picker = new IconPicker(editor.page, 'Swap icon')
  await picker.search('shape')
  await picker.icon('ring').click()
  const question = editor.page.getByRole('alertdialog')
  await question.getByRole('button', { name: 'Cancel' }).click()
  await expect(question).toHaveCount(0)
  await expect(panel.field('icon-name')).toContainText('square')
  expect((await editor.layer(icon.childIds[0])).rotation).toBe(-15)

  await section.getByRole('button', { name: 'Go back to the original icon' }).click()
  await expect(panel.field('icon-modified')).toBeHidden()
  const { childIds } = await editor.selected()
  expect(childIds).toHaveLength(1)
  expect((await editor.layer(childIds[0])).rotation).toBe(0)

  await section.getByRole('button', { name: 'Detach icon' }).click()
  await expect(section).toBeHidden()
  expect((await editor.selected()).id).toBe(icon.id)
})
