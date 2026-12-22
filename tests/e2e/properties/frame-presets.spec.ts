import { expect, test } from '@playwright/test'

import { usePanel } from '#tests/helpers/panel'
import { propertySection } from '#tests/helpers/properties'
import { toolbarToolTestId } from '#tests/helpers/test-ids'

const bench = usePanel()

const AIR = { type: 'FRAME', name: 'iPhone Air', width: 420, height: 912 }
const DESKTOP = { ...AIR, width: 1440, height: 1024 }

/** The one selected layer. */
async function selected() {
  const layers = await bench().readAll('selection', 'type', 'name', 'width', 'height')
  expect(layers).toHaveLength(1)
  return layers[0]
}

async function undoThenRedo(before: Partial<typeof AIR>, after: typeof AIR) {
  await bench().canvas.undo()
  expect(await selected()).toMatchObject(before)
  await bench().canvas.redo()
  expect(await selected()).toEqual(after)
}

test('the frame tool offers screen sizes, and one of them makes a frame', async () => {
  const { canvas, page } = bench()
  await bench().shape('RECTANGLE', [100, 100, 80, 80])
  await canvas.selectTool('frame')
  await expect(propertySection(page, 'Frame')).toBeVisible()

  const phone = page.getByRole('button', { name: 'iPhone Air 420 × 912' })
  const tablet = page.getByRole('button', { name: 'iPad mini 8.3 744 × 1133' })
  await expect(phone).toBeVisible()
  await expect(tablet).toBeHidden()
  await page.getByRole('button', { name: 'Tablet', exact: true }).click()
  await expect(tablet).toBeVisible()

  await phone.click()
  await canvas.waitForRender()
  expect(await selected()).toEqual(AIR)
  const pointer = page.getByTestId(toolbarToolTestId('SELECT'))
  await expect(pointer).toHaveAttribute('aria-pressed', 'true')
  await undoThenRedo({ type: 'RECTANGLE' }, AIR)
})

test('a frame takes another screen size and keeps its name', async () => {
  const { page } = bench()
  const sizes = page.getByRole('combobox', { name: 'Frame preset' })
  await sizes.click()
  await expect(page.getByRole('option', { name: 'Desktop', exact: true })).toBeVisible()
  await expect(page.getByRole('option', { name: 'Wireframe', exact: true })).toHaveCount(0)
  await page.getByRole('option', { name: 'Desktop', exact: true }).click()
  await expect(sizes).toContainText('Desktop')
  expect(await selected()).toEqual(DESKTOP)
  await undoThenRedo(AIR, DESKTOP)
})
