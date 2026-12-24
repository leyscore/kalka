import { expect, test } from '@playwright/test'

import { PanelBench } from '#tests/helpers/panel'
import { propertySection } from '#tests/helpers/properties'

/** Only a text says how it resizes: a width and a height need no heading of their own. */
const HEADINGS = { TEXT: 'Resizing', RECTANGLE: undefined, FRAME: undefined } as const

for (const type of ['TEXT', 'RECTANGLE', 'FRAME'] as const)
  test(`${type} layout names its sizing only when it needs to`, async ({ page }) => {
    const bench = await new PanelBench(page).open()
    const look = type === 'TEXT' ? { text: 'Sizing', fontSize: 24 } : {}
    await bench.shape(type, [100, 100, 240, 80], look)
    const layout = propertySection(page, 'Layout')
    for (const heading of ['Resizing', 'Dimensions'])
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
