import { expect, test } from '@playwright/test'

import { usePanel } from '#tests/helpers/panel'
import { propertyField, propertySection } from '#tests/helpers/properties'

const bench = usePanel()

const separateCorners = () =>
  propertySection(bench().page, 'Appearance').getByRole('button', {
    name: 'Independent corner radii'
  })
const separated = () => bench().selection('independentCorners')

/** Draws a frame with the frame tool, which leaves it selected. */
async function drawFrame(x: number, y: number) {
  const { canvas } = bench()
  await canvas.selectTool('frame')
  await canvas.drag(x, y, x + 110, y + 75)
  await canvas.waitForRender()
}

test.beforeEach(() => bench().canvas.clearCanvas())

test('independent corners toggle shows per-corner inputs', async () => {
  await drawFrame(120, 120)
  expect(await bench().selection('type')).toEqual(['FRAME'])
  expect(await separated()).toEqual([false])

  const grid = bench().page.locator('[data-corner-grid]')
  await separateCorners().click()
  await expect(grid.getByRole('spinbutton')).toHaveCount(4)
  await expect(grid).toBeVisible()
  expect(await separated()).toEqual([true])
  await separateCorners().click()
  await expect(grid).toBeHidden()
})

test('multi-selection independent corners toggle is one undo step', async () => {
  await drawFrame(80, 80)
  await drawFrame(240, 80)
  await bench().canvas.selectAll()
  await separateCorners().click()
  await expect.poll(separated).toEqual([true, true])
  await bench().canvas.undo()
  expect(await separated()).toEqual([false, false])
})

test('stroke sides toggle shows per-side weight inputs', async () => {
  await drawFrame(300, 50)
  const stroke = propertySection(bench().page, 'Stroke')
  await stroke.getByRole('button', { name: 'Add stroke' }).click()
  const sides = propertyField(bench().page, 'stroke-sides')
  await expect(sides).toBeVisible()

  const inputs = stroke.getByRole('spinbutton')
  const together = await inputs.count()
  await sides.click()
  await expect.poll(() => inputs.count()).toBeGreaterThan(together)
  await sides.click()
  await expect(inputs).toHaveCount(together)
})
