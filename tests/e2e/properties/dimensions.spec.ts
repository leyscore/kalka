import { expect, test } from '@playwright/test'

import { inBothThemes, PanelBench } from '#tests/helpers/panel'
import { propertyField, propertySection } from '#tests/helpers/properties'

inBothThemes((theme) => {
  test('values and long variable bindings share space with sizing controls', async ({ page }) => {
    const bench = await new PanelBench(page).open()
    await bench.shape('FRAME', [0, 0, 12345, 6789])
    const width = propertyField(page, 'width')

    // Even long numbers show whole, next to the menu that says how the side is sized.
    for (const [side, size] of Object.entries({ width: '12345', height: '6789' })) {
      const value = propertyField(page, side).locator('[data-slot="value"] > span').first()
      await expect(propertyField(page, side)).toContainText(size)
      await expect(value).toBeVisible()
      const hidden = () => value.evaluate((text) => text.scrollWidth - text.clientWidth)
      await expect.poll(hidden).toBeLessThanOrEqual(0)
    }

    const name = 'Dimensions/Content/Maximum comfortable width'
    await bench.extractVariable(width, 'Create number variable from 12345', name)
    await expect(width).toHaveAttribute('data-bound')
    if (theme === 'light')
      await expect(propertySection(page, 'Layout')).toHaveScreenshot('dimensions-bound-light.png')

    // Looking at the ways to size it does not take it off the variable.
    await width.getByRole('combobox', { name: 'Width', exact: true }).click()
    await expect(page.getByRole('option', { name: 'Fixed', exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(width).toHaveAttribute('data-bound')
  })
})
