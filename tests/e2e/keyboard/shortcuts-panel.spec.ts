import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'

const editor = useEditorSetup('/?test')

function panel() {
  return editor.page.getByRole('dialog', { name: 'Keyboard shortcuts' })
}

test('⌘/ opens the shortcuts the editor binds, grouped as in Figma', async () => {
  await editor.page.keyboard.press('ControlOrMeta+Slash')
  await expect(panel()).toBeVisible()
  const tools = panel().getByRole('region', { name: 'Tools' })
  await expect(tools.getByRole('listitem').filter({ hasText: 'Rectangle' })).toContainText('R')
  await editor.page.keyboard.press('Escape')
  await expect(panel()).toBeHidden()
})

test('a shortcut already pressed shows as used, and Ctrl+Shift+? opens the panel', async () => {
  await editor.canvas.click(400, 400)
  await editor.page.keyboard.press('r')
  await editor.page.keyboard.press('v')
  await editor.page.keyboard.press('Control+Shift+Slash')
  await expect(panel()).toBeVisible()
  const tools = panel().getByRole('region', { name: 'Tools' })
  await expect(tools.getByRole('listitem').filter({ hasText: 'Rectangle' })).toHaveAttribute(
    'data-used'
  )
  await expect(tools.getByRole('listitem').filter({ hasText: 'Ellipse' })).not.toHaveAttribute(
    'data-used'
  )

  await panel().getByRole('searchbox', { name: 'Filter shortcuts' }).fill('ellipse')
  await expect(panel().getByRole('listitem')).toHaveCount(1)
  await editor.page.keyboard.press('Escape')
  await expect(panel()).toBeHidden()
})

test('the help button and the command palette open the panel', async () => {
  await editor.page.getByRole('button', { name: 'Help' }).click()
  await editor.page.getByRole('menuitem', { name: /Keyboard Shortcuts/ }).click()
  await expect(panel()).toBeVisible()
  await editor.page.keyboard.press('Escape')
  await expect(panel()).toBeHidden()

  await editor.page.keyboard.press('ControlOrMeta+KeyK')
  await editor.page.keyboard.type('Keyboard Shortcuts')
  await editor.page.keyboard.press('Enter')
  await expect(panel()).toBeVisible()
  await editor.page.keyboard.press('Escape')
})

test('the panel opens on its filter, so typing narrows the list', async () => {
  await editor.page.keyboard.press('ControlOrMeta+Slash')
  await expect(panel()).toBeVisible()
  await expect(panel().getByRole('searchbox')).toBeFocused()
  await editor.page.keyboard.type('Rectangle')
  await expect(panel().getByRole('searchbox')).toHaveValue('Rectangle')
  await editor.page.keyboard.press('Escape')
})

test('a key clicked or pressed leaves the shortcuts that take it', async () => {
  await editor.page.keyboard.press('ControlOrMeta+Slash')
  const keyboard = panel().getByRole('group', { name: 'Keyboard' })
  const status = panel().getByRole('status')
  const all = await panel().getByRole('listitem').count()

  await keyboard.getByRole('button', { name: 'K', exact: true }).click()
  await expect(status).toHaveText(/^\d+ shortcuts$/)
  expect(await panel().getByRole('listitem').count()).toBeLessThan(all)

  // Focus is on the drawn keyboard now, so real keys pick on it and reach nothing else.
  await editor.page.keyboard.press('r')
  await expect(keyboard.getByRole('button', { name: 'R', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  await expect(panel().getByRole('listitem').filter({ hasText: 'Rectangle' })).toBeVisible()
  expect(await editor.page.evaluate(() => window.kalka?.getStore?.()?.state.activeTool)).not.toBe(
    'RECTANGLE'
  )

  await panel().getByRole('button', { name: 'Show everything' }).click()
  await expect(panel().getByRole('listitem')).toHaveCount(all)

  await panel().getByRole('tab', { name: 'View' }).click()
  await expect(panel().getByRole('region', { name: 'Zoom' })).toBeVisible()
  await expect(panel().getByRole('region', { name: 'Tools' })).toBeHidden()
  await editor.page.keyboard.press('Escape')
})
