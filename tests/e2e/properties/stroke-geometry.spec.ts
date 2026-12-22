import { expect, test } from '@playwright/test'

import { usePanel } from '#tests/helpers/panel'
import { propertyField, propertySection } from '#tests/helpers/properties'

const bench = usePanel()

const stroke = () => propertySection(bench().page, 'Stroke')
const settings = () => bench().page.getByRole('dialog', { name: 'Stroke settings' })
const openSettings = () => stroke().getByRole('button', { name: 'Stroke settings' }).click()

/** Draws a rectangle with one stroke, selected. */
async function strokedRectangle(x: number) {
  await bench().canvas.drawRect(x, 80, 120, 80)
  await stroke().getByRole('button', { name: 'Add stroke' }).click()
  await bench().canvas.waitForRender()
}

/** Undo reaches the canvas only once the settings are gone from the page. */
async function closeAndUndo() {
  await bench().page.keyboard.press('Escape')
  await expect(settings()).toHaveCount(0)
  await bench().canvas.undo()
}

test('shows geometry controls only after a stroke is added', async () => {
  const { canvas, page } = bench()
  await canvas.drawRect(100, 100, 120, 80)
  await expect(propertyField(page, 'stroke-cap')).toBeHidden()
  await stroke().getByRole('button', { name: 'Add stroke' }).click()
  await openSettings()
  for (const control of ['stroke-cap', 'stroke-join', 'stroke-miter-limit'])
    await expect(propertyField(page, control)).toBeVisible()
})

test('updates cap, join, and miter state from compact controls', async () => {
  for (const name of ['Round cap', 'Bevel join'])
    await settings().getByRole('button', { name }).click()
  await bench().type(settings().getByRole('spinbutton', { name: 'Miter limit' }), '12')

  // The layer and its stroke say the same.
  const [layer] = await bench().readAll(
    'selection',
    'strokeCap',
    'strokeJoin',
    'strokeMiterLimit',
    'strokes'
  )
  expect(layer).toMatchObject({ strokeCap: 'ROUND', strokeJoin: 'BEVEL', strokeMiterLimit: 12 })
  expect(layer.strokes).toHaveLength(1)
  expect(layer.strokes[0]).toMatchObject({ cap: 'ROUND', join: 'BEVEL' })

  await closeAndUndo()
  expect(await bench().selection('strokeMiterLimit')).toEqual([4])
})

test('applies mixed multi-selection joins in one undo step', async () => {
  await bench().canvas.clearCanvas()
  for (const x of [80, 260]) await strokedRectangle(x)
  await bench().canvas.selectAll()
  await openSettings()
  await settings().getByRole('button', { name: 'Round join' }).click()
  await expect.poll(() => bench().selection('strokeJoin')).toEqual(['ROUND', 'ROUND'])
  await closeAndUndo()
  expect(await bench().selection('strokeJoin')).toEqual(['MITER', 'MITER'])
})
