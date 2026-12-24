import { expect, test } from '@playwright/test'

import { inBothThemes, PanelBench } from '#tests/helpers/panel'
import { propertyField, propertySection } from '#tests/helpers/properties'

test.use({ viewport: { width: 1280, height: 1200 } })

inBothThemes((theme) => {
  test('typography groups remain directly editable', async ({ page }) => {
    const bench = await new PanelBench(page).open()
    const look = { text: 'Typography review', fontSize: 24 }
    const text = await bench.shape('TEXT', [100, 100, 240, 80], look)
    const typography = propertySection(page, 'Typography')
    await expect(propertyField(page, 'letterSpacing')).toContainText('px')
    await expect(propertyField(page, 'lineHeight')).toContainText('Auto')
    await expect(typography).toHaveScreenshot(`typography-groups-${theme}.png`)

    const center = { name: 'Align center horizontally', exact: true }
    await typography.getByRole('button', center).click()
    await expect
      .poll(() => bench.read(text, 'textAlignHorizontal'))
      .toEqual({ textAlignHorizontal: 'CENTER' })

    await typography.getByRole('button', { name: 'More text settings' }).click()
    await page.getByRole('switch', { name: 'Standard ligatures', exact: true }).click()
    const features = async () => (await bench.read(text, 'fontFeatures')).fontFeatures
    await expect.poll(features).toContainEqual({ tag: 'LIGA', enabled: false })
  })
})
