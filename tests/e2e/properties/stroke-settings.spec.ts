import { expect, test } from '@playwright/test'

import { inBothThemes, outline, PanelBench } from '#tests/helpers/panel'
import { propertySection } from '#tests/helpers/properties'

inBothThemes((theme) => {
  test('stroke settings are edited, dismissed, and follow the selection', async ({ page }) => {
    const bench = await new PanelBench(page).open()
    const look = { strokes: [outline({ weight: 2 })] }
    const line = await bench.shape('LINE', [100, 300, 180, 0], look)
    const rectangle = await bench.shape('RECTANGLE', [100, 100, 180, 120], look)

    const stroke = propertySection(page, 'Stroke')
    const trigger = stroke.getByRole('button', { name: 'Stroke settings' })
    const settings = page.getByRole('dialog', { name: 'Stroke settings' })
    const picture = (of: string) => `stroke-${of}-${theme}.png`

    await expect(stroke).toHaveScreenshot(picture('main'))
    await trigger.click()
    await settings.getByRole('switch', { name: 'Dashed stroke' }).click()
    await bench.type(settings.getByRole('spinbutton', { name: 'Dash', exact: true }), '10')
    const dashes = async () => (await bench.read(rectangle, 'strokes')).strokes[0].dashPattern?.[0]
    await expect.poll(dashes).toBe(10)
    await expect(settings).toHaveScreenshot(picture('dashed'))

    await page.keyboard.press('Escape')
    await expect(settings).toHaveCount(0)
    await expect(trigger).toBeFocused()

    // Left open, they turn to the layer selected next.
    await trigger.click()
    await bench.select(line)
    await settings.getByRole('button', { name: 'Round cap', exact: true }).click()
    const caps = async () =>
      (await bench.readAll([line, rectangle], 'strokeCap')).map(Object.values)
    await expect.poll(caps).toEqual([['ROUND'], ['NONE']])
    await expect(settings).toHaveScreenshot(picture('line'))
  })
})
