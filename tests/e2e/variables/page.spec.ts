import { expect, test } from '@playwright/test'

import { boxOf, useEditor } from '#tests/helpers/editor/session'
import { VariablesDesk, type VariablePlan } from '#tests/helpers/editor/variables'
import { openAppMenu } from '#tests/helpers/menu'
import { variablesAddTestId } from '#tests/helpers/test-ids'

const editor = useEditor()
const desk = new VariablesDesk(editor)

const RED: VariablePlan = { name: 'primary', type: 'COLOR', value: { r: 1, g: 0, b: 0, a: 1 } }
const BLUE: VariablePlan = { name: 'accent', type: 'COLOR', value: { r: 0, g: 0, b: 1, a: 1 } }
const GAP: VariablePlan = { name: 'gap', type: 'FLOAT', value: 8 }

/** Opens the page on a Brand collection with a red, a blue and a gap. */
const openBrand = () => desk.openWith('Brand', [RED, BLUE, GAP])

test('empty variables page offers to create a collection', async () => {
  await desk.open()
  await expect(desk.dialog.getByText('No variable collections')).toBeVisible()
  await desk.dialog.getByRole('button', { name: 'Create collection' }).click()
  await expect(desk.collection).toBeVisible()
  await expect(desk.dialog.getByText('No variable collections')).toHaveCount(0)

  await editor.press('Escape')
  await expect(desk.dialog).toBeHidden()
})

test('variables page opens on the token list, collection, and stylesheet', async () => {
  await openBrand()
  await expect(desk.collection.getByText('Default')).toBeVisible()
  for (const line of ['--color-primary: #FF0000', '--color-accent: #0000FF'])
    await expect(desk.stylesheet).toContainText(line)
})

test('search finds variables by name, by CSS name and by value', async () => {
  await openBrand()
  for (const [words, found] of [
    ['prim', 'primary'],
    ['--color-acc', 'accent'],
    ['#ff0000', 'primary']
  ]) {
    await desk.search.fill(words)
    await expect(desk.rows()).toHaveCount(1)
    await expect(desk.rows(found)).toBeVisible()
  }

  // A search that hides the selected variable lets it go: it is no longer shown for editing.
  await desk.pick('primary')
  await desk.search.fill('gap')
  await expect(desk.rows('gap')).toBeVisible()
  await expect(desk.inspector).toBeHidden()
  await expect(desk.collection).toBeVisible()
  await desk.search.fill('')
  await expect(desk.rows()).toHaveCount(3)
})

test('add variable menu creates non-color variable types', async () => {
  await openBrand()
  const { page } = editor
  await page.getByTestId('variables-add-variable').click()
  const number = page.getByTestId(variablesAddTestId('FLOAT'))
  const hint = number.getByText('Sizes, spacing, opacity')
  await expect(hint).toBeVisible()
  // The explanation is read whole, not cut at the edge of the menu.
  expect(await hint.evaluate((line) => line.scrollWidth - line.clientWidth)).toBeLessThanOrEqual(0)
  // Escape closes the menu alone, not the page under it.
  await editor.press('Escape')
  await expect(number).toBeHidden()
  await expect(desk.dialog).toBeVisible()

  // A new variable's name opens for typing in the list, as Figma does.
  await desk.add('FLOAT')
  await expect(desk.cell).toHaveValue('New number')
  await editor.press('Enter')
  await expect(desk.rows('New number')).toHaveCount(1)
  await desk.add('STRING')
  await page.keyboard.type('Label')
  await editor.press('Enter')
  await expect(desk.rows('Label')).toHaveCount(1)
  await desk.add('BOOLEAN')
  await editor.press('Enter')
  await expect(desk.rows('New boolean')).toHaveCount(1)
  await expect(desk.rows()).toHaveCount(6)
})

test('selecting a variable edits it in the inspector', async () => {
  await openBrand()
  await desk.rename('primary', 'brand')
  await expect(desk.rows('primary')).toHaveCount(0)
  await expect(desk.stylesheet).toContainText('--color-brand: #FF0000')

  await desk.pick('gap')
  const amount = desk.inspector.getByRole('spinbutton').first()
  await amount.fill('16')
  await amount.press('Tab')
  await expect(desk.rows('gap')).toContainText('16')
})

test('clicking the collection shows its modes while a variable is selected', async () => {
  await openBrand()
  await desk.pick('primary')
  await editor.page.getByTestId('variables-collection-tab').first().click()
  await expect(desk.collection.getByTestId('variables-add-mode')).toBeVisible()
  await expect(desk.inspector).toBeHidden()
})

test('deleting a variable removes its row', async () => {
  await openBrand()
  await desk.pick('accent')
  await desk.inspector.getByTestId('variables-delete-variable').click()
  await expect(desk.rows('accent')).toHaveCount(0)
  await expect(desk.rows()).toHaveCount(2)
  await expect(desk.collection).toBeVisible()
})

test('a new mode is switched manually until a condition is picked', async () => {
  await openBrand()
  await desk.collection.getByTestId('variables-add-mode').click()
  const modes = desk.collection.getByTestId('variables-mode')
  await expect(modes).toHaveCount(2)
  const added = modes.nth(1)
  const css = added.getByTestId('variables-mode-css')
  // The columns of the list say when each mode applies, too.
  const list = editor.page.getByTestId('token-list')
  await expect(css).toHaveText('[data-brand="mode-2"]')
  await expect(list).toContainText('Mode 2[data-brand="mode-2"]')

  await added.getByRole('combobox', { name: 'Mode 2: Applies when' }).click()
  await editor.page.getByRole('option', { name: 'Screen is narrower than' }).click()
  await expect(css).toHaveText('@media (max-width: 640px)')
  const width = added.getByRole('spinbutton', { name: 'Mode 2: Width' })
  await width.fill('480')
  await width.press('Enter')
  await expect(css).toHaveText('@media (max-width: 480px)')
  await expect(list).toContainText('Mode 2Screen is narrower than 480px')
})

test('manual modes switch by the attribute the collection names', async () => {
  await openBrand()
  await desk.collection.getByTestId('variables-add-mode').click()
  const css = desk.collection.getByTestId('variables-mode').last().getByTestId('variables-mode-css')
  await expect(css).toHaveText('[data-brand="mode-2"]')

  const attribute = desk.collection.getByTestId('variables-mode-attribute')
  await attribute.fill('data scheme')
  await expect(attribute).toHaveAttribute('aria-invalid', 'true')
  // A refused attribute keeps the focus, so it can be corrected.
  await attribute.press('Enter')
  await expect(attribute).toBeFocused()
  await expect(css).toHaveText('[data-brand="mode-2"]')

  await attribute.fill('data-scheme')
  await attribute.press('Enter')
  await expect(css).toHaveText('[data-scheme="mode-2"]')
  await expect(attribute).not.toHaveAttribute('aria-invalid', 'true')
})

test('color swatch opens color picker', async () => {
  await openBrand()
  await desk.pick('primary')
  await desk.inspector.getByRole('button', { name: 'Edit color' }).first().click()
  const picker = editor.page.locator('[data-picker-content]')
  await expect(picker).toBeVisible()
  // Escape closes the picker alone.
  await editor.press('Escape')
  await expect(picker).toBeHidden()
  await expect(desk.dialog).toBeVisible()
})

test('the View menu opens the variables page', async () => {
  const menu = await openAppMenu(editor.page, 'View')
  await menu.getByRole('menuitem', { name: 'Variables…' }).click()
  await expect(desk.dialog).toBeVisible()
  await desk.dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(desk.dialog).toBeHidden()
})

test('a value points at another variable and detaches to what it showed', async () => {
  await openBrand()
  await desk.pick('accent')
  const picker = desk.inspector.getByTestId('variables-use-variable').first()
  await picker.click()
  await editor.page
    .getByRole('dialog', { name: 'Use a variable' })
    .getByRole('option', { name: /primary/ })
    .click()
  await expect(desk.rows('accent')).toContainText('primary')

  // Detach sits in the same picker, as in the Properties panel, and leaves the red it showed.
  await picker.click()
  await editor.page.getByRole('button', { name: 'Detach variable' }).click()
  await expect(desk.rows('accent')).toContainText('#FF0000')
  await expect(desk.rows('accent')).not.toContainText('primary')
})

test('a name is edited in place and a CSS name CSS cannot use is refused', async () => {
  await openBrand()
  await desk.rows('primary').getByText('primary', { exact: true }).dblclick()
  await desk.cell.fill('Signal')
  await editor.press('Enter')
  await expect(desk.rows('Signal')).toHaveCount(1)
  await expect(desk.name).toHaveValue('Signal')

  const cssName = editor.page.getByTestId('variables-css-name')
  await cssName.fill('not valid')
  await expect(cssName).toHaveAttribute('aria-invalid', 'true')
  // A refused name keeps the focus, so it can be corrected.
  await cssName.press('Enter')
  await expect(cssName).toBeFocused()
  await expect(desk.stylesheet).not.toContainText('not valid')

  // A pasted `var(--…)` is read as the name inside it.
  await cssName.fill('var(--signal-color)')
  await cssName.press('Enter')
  await expect(desk.stylesheet).toContainText('--signal-color: #FF0000')
})

test('several tokens are duplicated, grouped, and deleted together', async () => {
  await openBrand()
  await desk.rows('primary').click()
  await desk.rows('accent').click({ modifiers: ['ControlOrMeta'] })
  await expect(desk.severalInspector).toContainText('2 variables selected')
  await desk.rows('accent').click({ button: 'right' })
  await editor.page.getByTestId('variables-duplicate').click()
  await expect(desk.rows()).toHaveCount(5)

  // The copies are what is selected now, so they are what goes in the group.
  const groupName = editor.page.getByTestId('variables-group-name')
  await groupName.fill('Copies')
  await groupName.press('Enter')
  const group = editor.page.getByTestId('variables-group').filter({ hasText: 'Copies' })
  await expect(group).toContainText('2')

  await group.click()
  await expect(desk.rows()).toHaveCount(2)
  await desk.rows().first().click()
  await desk
    .rows()
    .last()
    .click({ modifiers: ['Shift'] })
  await editor.press('Delete')
  // Emptied, the group goes, and the list shows everything that is left.
  await expect(group).toHaveCount(0)
  await expect(desk.rows()).toHaveCount(3)
  for (const { name } of [RED, BLUE, GAP]) await expect(desk.rows(name)).toHaveCount(1)
})

test('undo and redo reach the document from inside the page', async () => {
  await openBrand()
  await desk.rename('accent', 'link')
  // Enter commits and hands the keyboard back to the list, on the selected row.
  await expect(desk.rows('link')).toBeFocused()
  await editor.press('Mod+z')
  await expect(desk.rows('accent')).toHaveCount(1)
  await editor.press('Mod+Shift+z')
  await expect(desk.rows('link')).toHaveCount(1)

  const listed = await desk.rows().allTextContents()
  await desk.rows('link').click()
  await editor.press('Delete')
  await expect(desk.rows()).toHaveCount(2)
  await editor.press('Mod+z')
  // The deleted variable comes back in its place, not at the end.
  await expect(desk.rows()).toHaveText(listed)
})

test('a field with pending text keeps its own undo, and menus hold undo back', async () => {
  await openBrand()
  await desk.rename('gap', 'space')
  await desk.name.click()
  await editor.press('End')
  await editor.page.keyboard.type('-draft')
  await editor.press('Mod+z')
  await expect(desk.name).toHaveValue('space')
  await expect(desk.rows('space')).toHaveCount(1)
  await desk.name.blur()

  // With the row's menu open, the rename stays done.
  await desk.rows('space').click({ button: 'right' })
  await expect(editor.page.getByTestId('variables-row-menu')).toBeVisible()
  await editor.press('Mod+z')
  await expect(desk.rows('space')).toHaveCount(1)
})

test('the add menu opens under its button after the page changes width', async () => {
  await openBrand()
  const { page } = editor
  const usual = page.viewportSize()
  if (!usual) throw new Error('The window has no size')
  const add = page.getByTestId('variables-add-variable')
  try {
    // A narrow page keeps the icon alone, a wide one says what it does.
    await page.setViewportSize({ ...usual, width: 800 })
    await expect(add).toHaveText('')
    await page.setViewportSize({ ...usual, width: 1600 })
    await expect(add).toHaveText('Create variable')

    await add.click()
    const button = await boxOf(add)
    const menu = await boxOf(page.getByRole('menu'))
    expect(menu.y).toBeGreaterThan(button.y)
    expect(menu.x + menu.width).toBeGreaterThan(button.x)
    expect(menu.x).toBeLessThan(button.x + button.width)
  } finally {
    await page.setViewportSize(usual)
  }
})
