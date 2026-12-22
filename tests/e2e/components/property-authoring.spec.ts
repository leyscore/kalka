import { expect, test } from '@playwright/test'

import {
  componentPropertyDefinitions,
  createPropertyAuthoringScene,
  nestedInstanceText,
  type PropertyAuthoringScene
} from '#tests/helpers/components/properties'
import { useEditor } from '#tests/helpers/editor/session'
import { propertySection } from '#tests/helpers/properties'

const editor = useEditor()
let scene: PropertyAuthoringScene

test.beforeEach(async () => {
  scene = await createPropertyAuthoringScene(editor.page)
  await editor.canvas.waitForRender()
})

const definitions = () => componentPropertyDefinitions(editor.page, scene.buttonId)

/** Makes the label's words a property of the button, from the Typography section. */
async function makeLabelProperty() {
  await editor.select(scene.labelId)
  const typography = propertySection(editor.page, 'Typography')
  await typography.getByRole('button', { name: /Use a component property/ }).click()
  await editor.page.getByRole('menuitem', { name: /Create property/ }).click()
  await expect(typography.getByRole('button', { name: 'Detach property' })).toBeVisible()
}

/** Opens the + menu of the selected component's properties. */
async function addToProperties(kind: RegExp) {
  const { page } = editor
  const properties = propertySection(page, 'Properties')
  await properties.getByRole('button', { name: 'Create property…' }).click()
  await page.getByRole('menuitem', { name: kind }).click()
}

test('links a layer field to a new property from the section that owns the field', async () => {
  await makeLabelProperty()
  await expect.poll(definitions).toEqual([{ name: 'Label', type: 'TEXT', defaultValue: 'Button' }])
})

test('edits a property from its row and adds another from the section menu', async () => {
  await makeLabelProperty()
  await editor.select(scene.buttonId)
  const { page } = editor
  await propertySection(page, 'Properties')
    .getByRole('button', { name: /^Label/ })
    .click()
  // `popover` is the dialog's name before each edit; the first edit renames it.
  for (const [popover, field, value] of [
    ['Label', 'Name', 'Caption'],
    ['Caption', 'Default value', 'Continue']
  ]) {
    const input = page.getByRole('dialog', { name: popover }).getByRole('textbox', { name: field })
    await input.fill(value)
    await input.press('Enter')
  }
  await editor.press('Escape')
  await addToProperties(/^Boolean$/)

  await expect.poll(definitions).toEqual([
    { name: 'Caption', type: 'TEXT', defaultValue: 'Continue' },
    { name: 'Boolean', type: 'BOOLEAN', defaultValue: 'true' }
  ])
})

test('exposes a nested instance and sets its properties from the outer instance', async () => {
  await makeLabelProperty()
  const { page } = editor
  await editor.select(scene.cardId)
  await addToProperties(/Nested instances/)
  const nested = page.getByRole('dialog', { name: 'Nested instances' })
  await nested.getByRole('checkbox', { name: 'Action' }).click()
  await editor.press('Escape')

  await editor.select(scene.cardInstanceId)
  const outer = propertySection(page, 'Component properties')
  await expect(outer.getByRole('button', { name: 'Action' })).toBeVisible()
  await outer.getByRole('textbox', { name: 'Label' }).fill('Upgrade')
  await editor.press('Enter')
  await expect.poll(() => nestedInstanceText(page, scene.cardInstanceId, 'Action')).toBe('Upgrade')
})
