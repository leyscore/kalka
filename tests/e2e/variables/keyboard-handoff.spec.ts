import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'

const editor = useEditorSetup()

const row = (name: string) => editor.page.getByTestId('variable-row').filter({ hasText: name })
const groupName = () => editor.page.getByTestId('variables-group-name')

test.beforeAll(async () => {
  await editor.page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Kalka store not initialized')
    const space = store.graph.createCollection('Space')
    store.graph.createMode(space.id, 'Compact')
    const gutter = store.graph.createVariable('Gutter', 'FLOAT', space.id, 24)
    gutter.unit = 'rem'
    store.graph.createVariable('Depth', 'FLOAT', space.id, 8)
    store.graph.createVariable('Margin', 'FLOAT', space.id, 32)
    store.state.sceneVersion++
  })
  await editor.page
    .getByRole('region', { name: 'Variables' })
    .getByRole('button', { name: 'Open variables' })
    .click()
})

test('Rename in the menu of a row leaves its name ready to type over', async () => {
  await row('Depth').click({ button: 'right' })
  await editor.page.getByRole('menuitem', { name: 'Rename' }).click()

  await expect(editor.page.getByTestId('variables-cell-input')).toBeFocused()
  await editor.page.keyboard.type('Height')
  await editor.page.keyboard.press('Enter')
  await expect(row('Height')).toHaveCount(1)
  await expect(row('Depth')).toHaveCount(0)
  editor.canvas.assertNoErrors()
})

test('New group in the menu leaves its name ready to type, for one token or several', async () => {
  const newGroup = async (name: string) => {
    await row(name).click({ button: 'right' })
    await editor.page.getByTestId('variables-move-to-group').click()
    await editor.page.getByTestId('variables-new-group').click()
    await expect(groupName()).toBeFocused()
  }
  const group = (name: string) =>
    editor.page.getByTestId('variables-group').filter({ hasText: name })

  await newGroup('Height')
  await editor.page.keyboard.type('Shape')
  await editor.page.keyboard.press('Enter')
  await expect(group('Shape')).toContainText('1')

  await row('Gutter').click()
  await row('Margin').click({ modifiers: ['ControlOrMeta'] })
  await newGroup('Margin')
  await editor.page.keyboard.type('Layout')
  await editor.page.keyboard.press('Enter')
  await expect(group('Layout')).toContainText('2')
  editor.canvas.assertNoErrors()
})

test('a number follows its token to another unit', async () => {
  await row('Gutter').click()
  const inspector = editor.page.getByTestId('token-inspector')
  const value = inspector.getByRole('spinbutton').first()
  await expect(value).toHaveValue('1.5')

  await inspector.getByRole('combobox', { name: 'Unit' }).click()
  await editor.page.getByRole('option', { name: 'px', exact: true }).click()
  await expect(value).toHaveValue('24')
  editor.canvas.assertNoErrors()
})

test('the CSS of a preset condition can be written by hand', async () => {
  await editor.page.getByTestId('variables-collection-tab').first().click()
  await editor.page.getByTestId('variables-mode-column').filter({ hasText: 'Compact' }).click()
  const mode = editor.page.getByTestId('variables-mode')
  const condition = mode.getByTestId('variables-mode-condition')
  const pick = async (name: string) => {
    await condition.click()
    await editor.page.getByRole('option', { name }).click()
  }
  const css = mode.getByRole('textbox', { name: 'Compact: Condition' })

  await pick('Screen narrower than')
  await expect(css).toHaveCount(0)
  await pick('Custom')
  await expect(css).toHaveValue('@media (max-width: 640px)')

  await css.fill('@media (max-width: 40rem)')
  await css.press('Enter')
  await expect(css).toHaveValue('@media (max-width: 40rem)')
  await pick('Screen wider than')
  await expect(mode.getByTestId('variables-mode-css')).toHaveText('@media (min-width: 640px)')
  editor.canvas.assertNoErrors()
})
