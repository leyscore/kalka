import { expect, test } from '@playwright/test'

import { PanelBench } from '#tests/helpers/panel'
import { propertySection } from '#tests/helpers/properties'

/** The heading above a layer's width and height. */
const HEADINGS = { TEXT: 'Resizing', RECTANGLE: 'Dimensions', FRAME: 'Dimensions' } as const

for (const type of ['TEXT', 'RECTANGLE', 'FRAME'] as const)
  test(`${type} layout uses one appropriate sizing heading`, async ({ page }) => {
    const bench = await new PanelBench(page).open()
    const look = type === 'TEXT' ? { text: 'Sizing', fontSize: 24 } : {}
    await bench.shape(type, [100, 100, 240, 80], look)
    const layout = propertySection(page, 'Layout')
    for (const heading of new Set(Object.values(HEADINGS)))
      await expect(layout.getByText(heading, { exact: true })).toHaveCount(
        heading === HEADINGS[type] ? 1 : 0
      )
    await expect(layout).toHaveScreenshot(`layout-${type.toLowerCase()}.png`)
  })

test('missing paint styles stay visible and detachable', async ({ page }) => {
  const bench = await new PanelBench(page).open()
  await bench.shape('RECTANGLE', [100, 100, 240, 80], { fillStyleId: 'missing:style' })
  const applied = page.getByTestId('applied-fill-style')
  await expect(applied).toHaveText(/missing:style/)
  await expect(applied).toHaveCount(1)
  await expect(propertySection(page, 'Fill')).toHaveScreenshot('fill-missing-style.png')
  await page.getByTestId('fill-style-detach').click()
  await expect(applied).toHaveCount(0)
})
