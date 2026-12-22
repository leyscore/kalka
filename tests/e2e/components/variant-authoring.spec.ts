import { expect, test } from '@playwright/test'

import { variant, variantProperty } from '#tests/helpers/editor/components'
import { useEditor } from '#tests/helpers/editor/session'
import { propertySection } from '#tests/helpers/properties'

const editor = useEditor()

const properties = () => propertySection(editor.page, 'Properties')

/** Opens a property's row, whose popover renames it and lists its values. */
async function openProperty(name: string) {
  await properties()
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .click()
  return editor.page.getByRole('dialog', { name })
}

async function renameProperty(from: string, to: string) {
  const name = (await openProperty(from)).getByRole('textbox', { name: 'Name' })
  await name.fill(to)
  await editor.press('Enter', 'Escape')
  await expect(properties().getByRole('button', { name: new RegExp(`^${to}`) })).toBeVisible()
}

test('authors multiple variant dimensions and reports duplicate combinations', async () => {
  const large = { Variant: 'Primary', 'Property 2': 'Large' }
  const ids = await editor.arrange([
    {
      type: 'COMPONENT_SET',
      name: 'Button',
      componentPropertyDefinitions: [
        variantProperty('Variant', ['Primary', 'Secondary']),
        variantProperty('Property 2', ['Small', 'Large'])
      ],
      holds: [
        variant({ ...large, 'Property 2': 'Small' }),
        variant(large, { x: 160 }),
        variant({ Variant: 'Secondary', 'Property 2': 'Small' }, { y: 120 })
      ]
    }
  ])
  const largeId = ids['Variant=Primary, Property 2=Large']
  await editor.select(ids.Button)
  await renameProperty('Variant', 'Type')
  await renameProperty('Property 2', 'Size')

  // The + of the section adds a property named Property 1, whose only value is Default.
  await properties().getByRole('button', { name: 'Create property…' }).click()
  await editor.page.getByRole('menuitem', { name: 'Variant', exact: true }).click()
  await renameProperty('Property 1', 'State')
  const names = (await editor.layer(ids.Button)).componentPropertyDefinitions.map(
    ({ name }) => name
  )
  expect(names).toEqual(['Type', 'Size', 'State'])

  await editor.select(largeId)
  const values = propertySection(editor.page, 'Variants')
  const field = (name: string) => values.getByRole('textbox', { name })
  const warning = values.getByRole('alert')
  for (const [name, value] of [
    ['Type', 'Primary'],
    ['Size', 'Large'],
    ['State', 'Default']
  ])
    await expect(field(name)).toHaveValue(value)

  // Small is the first variant's: the value is refused and nothing is recorded.
  await field('Size').fill('Small')
  await field('Size').blur()
  await expect(warning).toContainText('Duplicate variant values')
  await expect(field('Size')).toHaveValue('Large')
  expect(await editor.layer(largeId)).toMatchObject({
    name: 'Type=Primary, Size=Large, State=Default',
    componentPropertyValues: { Type: 'Primary', Size: 'Large', State: 'Default' }
  })
  const lastStep = await editor.page.evaluate(
    () => window.kalka?.getStore?.()?.undo.undoLabel ?? null
  )
  expect(lastStep).toBe('Rename property')

  await field('Size').fill('Medium')
  await field('Size').blur()
  await expect(warning).toHaveCount(0)
  await expect
    .poll(async () => (await editor.layer(largeId)).componentPropertyValues.Size)
    .toBe('Medium')

  await editor.press('Mod+z')
  await expect(field('Size')).toHaveValue('Large')
  await expect(warning).toHaveCount(0)
})

test('adds a variant to a standalone component the way Figma does', async () => {
  const { page } = editor
  const { Chip } = await editor.arrange([
    { type: 'COMPONENT', name: 'Chip', x: 40, y: 40, width: 80, height: 32 }
  ])
  await editor.select(Chip)
  await page.getByRole('button', { name: 'Add variant' }).click()

  const set = async () => (await editor.layers())[0]
  const variants = async () => {
    const { childIds } = await set()
    return Promise.all(childIds.map(async (id) => (await editor.layer(id)).name))
  }
  await expect.poll(variants).toEqual(['Property 1=Default', 'Property 1=Variant2'])
  expect((await editor.layer(Chip)).parentId).toBe((await set()).id)

  await editor.select((await set()).id)
  await expect(properties().getByRole('button', { name: /^Property 1/ })).toContainText(
    'Default, Variant2'
  )
  // Removing a value variants use first asks which value they take instead.
  const popover = await openProperty('Property 1')
  await popover.getByRole('textbox', { name: 'Add value' }).fill('Hover')
  await editor.press('Enter')
  await popover.getByRole('button', { name: 'Remove Variant2' }).click()
  await popover.getByRole('combobox', { name: /Variants with Variant2 move to/ }).click()
  await page.getByRole('option', { name: 'Hover', exact: true }).click()
  await expect.poll(variants).toEqual(['Property 1=Default', 'Property 1=Hover'])
})
