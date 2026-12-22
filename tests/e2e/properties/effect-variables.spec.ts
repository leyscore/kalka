import { expect, test } from '@playwright/test'

import { PanelBench, shadow } from '#tests/helpers/panel'
import { propertyField, propertySection } from '#tests/helpers/properties'

const SOFT = { r: 0.1, g: 0.2, b: 0.6, a: 0.5 }

test('binds a shadow’s blur and colour to variables, which follow the mode', async ({ page }) => {
  const bench = await new PanelBench(page).open()
  const shape = { effects: [shadow({ radius: 4 })] }
  const box = await bench.shape('RECTANGLE', [100, 100, 180, 120], shape)
  // The blur is 24, or 40 in the collection's dark mode.
  const collection = await bench.ask(({ editor, with: soft }) => {
    const { graph } = editor
    const { id } = graph.createCollection('Elevation')
    graph.addMode(id, 'dark', 'Dark')
    const blur = graph.createVariable('Blur/Md', 'FLOAT', id, 24)
    editor.updateVariableValue(blur.id, 'dark', 40)
    graph.createVariable('Shadow/Soft', 'COLOR', id, soft)
    return id
  }, SOFT)
  const drawn = async () => (await bench.read(box, 'effects')).effects[0]

  const effects = propertySection(page, 'Effects')
  const radius = propertyField(page, 'effects/0/radius')
  await propertyField(page, 'effect-expand').click()
  await bench.applyVariable(radius, 'Blur/Md')
  await expect(radius).toHaveAttribute('data-bound')
  await expect.poll(drawn).toMatchObject({ radius: 24 })

  const settings = effects.locator('[data-slot="effect-settings"]')
  await settings.getByRole('button', { name: 'Apply variable' }).last().click()
  await page.getByRole('option', { name: 'Shadow/Soft' }).click()
  await expect(effects).toContainText('Shadow/Soft')
  await expect.poll(drawn).toMatchObject({ color: SOFT })
  const { boundVariables } = await bench.read(box, 'boundVariables')
  expect(new Set(Object.keys(boundVariables))).toEqual(
    new Set(['effects/0/color', 'effects/0/radius'])
  )

  await bench.ask(({ editor, with: id }) => editor.setActiveMode(id, 'dark'), collection)
  await expect.poll(drawn).toMatchObject({ radius: 40 })
})
