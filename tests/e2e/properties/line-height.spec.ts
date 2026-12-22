import { expect, test } from '@playwright/test'

import { PanelBench } from '#tests/helpers/panel'
import { propertyField } from '#tests/helpers/properties'

test.use({ viewport: { width: 1280, height: 1200 } })

test('automatic line height survives focus and can be restored with undo', async ({ page }) => {
  const bench = await new PanelBench(page).open()
  const look = { text: 'Line height', fontSize: 24, lineHeight: null }
  const text = await bench.shape('TEXT', [100, 100, 240, 80], look)
  const field = propertyField(page, 'lineHeight')
  const input = page.getByRole('spinbutton', { name: 'Line height', exact: true })
  const mode = page.getByRole('combobox', { name: 'Line height mode' })
  const lineHeight = async () => (await bench.read(text, 'lineHeight')).lineHeight
  await expect(field).toContainText('Auto')

  // The input offers the height the font size makes, and leaving it there keeps it automatic.
  await bench.set(text, { fontSize: 30 })
  await input.focus()
  await expect(input).toHaveValue('36')
  await input.press('Escape')
  await expect.poll(lineHeight).toBeNull()

  await bench.type(input, '32')
  await expect.poll(lineHeight).toBe(32)
  await bench.choose(mode, 'Auto')
  await expect(field).toContainText('Auto')
  await bench.undoAfter('Typography')
  await expect.poll(lineHeight).toBe(32)

  // Automatic also takes the text off a variable, until undone.
  const offer = 'Create number variable from 32'
  await bench.extractVariable(field, offer, 'Typography/Line height/Body')
  await expect(field).toHaveAttribute('data-bound')
  await bench.choose(mode, 'Auto')
  await expect(field).not.toHaveAttribute('data-bound')
  await expect(field).toContainText('Auto')
  await bench.undoAfter('Typography')
  await expect(field).toHaveAttribute('data-bound')
})
