import { expect, test } from '@playwright/test'

import { solid, usePanel } from '#tests/helpers/panel'
import { propertyField, propertySection } from '#tests/helpers/properties'

let rectangle = ''

const bench = usePanel('/', async (opened) => {
  rectangle = await opened.inspect({
    type: 'RECTANGLE',
    x: 160,
    y: 160,
    width: 160,
    height: 100,
    fills: [solid(0.85, 0.2, 0.15)],
    shader: {
      preset: 'mesh-gradient',
      colors: [solid(0.2, 0.3, 0.9).color, solid(0.9, 0.4, 0.6).color],
      params: {},
      speed: 0.5
    }
  })
})

const read = async () => bench().read(rectangle, 'blendMode', 'fills', 'shader')
const layerBlend = async () => (await read()).blendMode
const fillBlend = async () => (await read()).fills[0].blendMode ?? 'NORMAL'
const shader = async () => (await read()).shader?.preset

const blendModes = (section: string) =>
  propertySection(bench().page, section).getByRole('combobox', { name: 'Blend mode' })
const option = (name: string) => bench().page.getByRole('option', { name, exact: true })

test('hovering a blend mode previews it on the canvas and leaves no trace', async () => {
  const [blend, edit] = [await layerBlend(), await bench().lastEdit()]
  await blendModes('Appearance').click()
  for (const [name, mode] of Object.entries({ Multiply: 'MULTIPLY', Screen: 'SCREEN' })) {
    await option(name).hover()
    await expect.poll(layerBlend).toBe(mode)
    expect(await bench().lastEdit()).toBe(edit)
  }
  await bench().page.keyboard.press('Escape')
  await expect.poll(layerBlend).toBe(blend)
  expect(await bench().lastEdit()).toBe(edit)
})

test('choosing a hovered blend mode commits it as one undoable change', async () => {
  const blend = await layerBlend()
  await blendModes('Appearance').click()
  await option('Multiply').hover()
  await option('Overlay').click()
  await expect.poll(layerBlend).toBe('OVERLAY')
  expect(await bench().lastEdit()).toBe('Change blend mode')
  await bench().canvas.undo()
  expect(await layerBlend()).toBe(blend)
})

test('a fill blend mode previews on hover and commits on choice', async () => {
  await propertySection(bench().page, 'Fill').getByTestId('fill-picker-swatch').click()
  await bench().page.getByTestId('fill-picker-blend-mode').click()
  await option('Multiply').hover()
  await expect.poll(fillBlend).toBe('MULTIPLY')
  await option('Screen').click()
  await expect.poll(fillBlend).toBe('SCREEN')
})

test('a shader preset previews on hover and commits on choice', async () => {
  const presets = propertyField(bench().page, 'shader-preset')
  await presets.click()
  await option('Warp').hover()
  await expect.poll(shader).toBe('warp')
  await bench().page.keyboard.press('Escape')
  await expect.poll(shader).toBe('mesh-gradient')

  await presets.click()
  await option('Warp').hover()
  await option('Grain gradient').click()
  await expect.poll(shader).toBe('grain-gradient')
  expect(await bench().lastEdit()).toBe('Change shader')
})
