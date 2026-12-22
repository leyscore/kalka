import { expect, test } from '@playwright/test'

import { DesignPanel } from '#tests/helpers/editor/design-panel'
import { box, place } from '#tests/helpers/editor/layout'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/')
const panel = new DesignPanel(editor)

test('Tab goes from X to Y, and Shift+Tab back', async () => {
  const { Card } = await editor.arrange([box('Card', 180, 100, 120, 140)])
  await editor.select(Card)
  const [x, y] = ['X Axis', 'Y Axis'].map((name) => panel.number(name))
  await x.focus()
  await editor.press('Tab')
  await expect(y).toBeFocused()
  await editor.press('Shift+Tab')
  await expect(x).toBeFocused()
})

test('a list and a switch are used without the mouse', async () => {
  const { Title } = await editor.arrange([
    { type: 'TEXT', name: 'Title', text: 'Without a mouse', ...place(120, 140, 260, 80) }
  ])
  await editor.select(Title)

  await panel.section('Typography').getByRole('combobox', { name: 'Text case' }).focus()
  await editor.press('Enter')
  const uppercase = editor.page.getByRole('option', { name: 'Uppercase' })
  await expect(uppercase).toBeVisible()
  // The first letters of an option go to it.
  await editor.page.keyboard.type('Upp')
  await expect(uppercase).toBeFocused()
  await editor.press('Enter')
  await expect(uppercase).toHaveCount(0)
  await expect.poll(async () => (await editor.layer(Title)).textCase).toBe('UPPER')

  await panel.section('Typography').getByRole('button', { name: 'More text settings' }).focus()
  await editor.press('Enter')
  const ligatures = editor.page.getByRole('switch', { name: 'Standard ligatures' })
  await ligatures.focus()
  await editor.press('Space')
  await expect
    .poll(async () => (await editor.layer(Title)).fontFeatures)
    .toContainEqual({ tag: 'LIGA', enabled: false })
})
