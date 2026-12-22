import { expect, test } from '@playwright/test'

import { usePanel } from '#tests/helpers/panel'
import { propertyField, propertySection } from '#tests/helpers/properties'

const bench = usePanel()

const appearance = () => propertySection(bench().page, 'Appearance')
const smoothing = () => appearance().getByRole('spinbutton', { name: 'Corner smoothing' })
const smoothed = () => bench().selection('cornerSmoothing')

/** Two frames side by side, each with its corner smoothing, both selected. */
const frames = (...values: number[]) =>
  bench().sketch(
    ...values.map((cornerSmoothing, column) => ({
      type: 'FRAME' as const,
      x: 80 + 180 * column,
      y: 80,
      width: 120,
      height: 80,
      cornerRadius: 20,
      cornerSmoothing
    }))
  )

test('shows smoothing for corner-capable nodes and keeps it with independent radii', async () => {
  const { canvas, page } = bench()
  const field = propertyField(page, 'corner-smoothing')
  await canvas.selectTool('frame')
  await canvas.drag(100, 100, 220, 180)
  // Smoothing opens with the corners, or shows by itself once a layer has some.
  await expect(field).toBeHidden()
  await appearance().getByRole('button', { name: 'Independent corner radii' }).click()
  await expect(page.locator('[data-corner-grid]')).toBeVisible()
  await expect(field).toBeVisible()

  // A line has no corners.
  await canvas.pressKey('l')
  await canvas.drag(300, 100, 420, 160)
  await expect(field).toBeHidden()
})

test('updates normalized smoothing and undoes the committed edit', async () => {
  await bench().canvas.clearCanvas()
  await bench().select(...(await frames(0)))
  await appearance().getByRole('button', { name: 'Independent corner radii' }).click()
  await bench().type(smoothing(), '75')
  expect(await smoothed()).toEqual([0.75])
  await bench().canvas.undo()
  expect(await smoothed()).toEqual([0])
})

test('restores mixed per-node values in one undo step', async () => {
  await bench().canvas.clearCanvas()
  await bench().select(...(await frames(0.2, 0.8)))
  await bench().type(smoothing(), '60')
  expect(await smoothed()).toEqual([0.6, 0.6])
  await bench().canvas.undo()
  expect(await smoothed()).toEqual([0.2, 0.8])
})
