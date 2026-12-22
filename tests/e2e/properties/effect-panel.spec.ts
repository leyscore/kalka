import { expect, test } from '@playwright/test'

import { inBothThemes, PanelBench, shadow } from '#tests/helpers/panel'
import { propertySection } from '#tests/helpers/properties'

inBothThemes((theme) => {
  test('effects are set up in the section, undone, changed and removed', async ({ page }) => {
    const bench = await new PanelBench(page).open()
    const box = await bench.shape('RECTANGLE', [100, 100, 180, 120], { effects: [shadow()] })
    const radii = async () => (await bench.read(box, 'effects')).effects.map(({ radius }) => radius)

    const effects = propertySection(page, 'Effects')
    const radius = effects.getByRole('spinbutton', { name: 'Radius', exact: true })
    await effects.getByRole('button', { name: 'Expand effect settings' }).click()
    if (theme === 'light') await expect(effects).toHaveScreenshot('inline-shadow-light.png')
    await bench.type(radius, '20')
    await expect.poll(radii).toEqual([20])
    await bench.undoAfter('Effects')
    await expect.poll(radii).toEqual([12])

    // The settings stay open for another kind of effect, and go with it.
    await bench.choose(
      effects.getByRole('combobox', { name: 'Effects', exact: true }),
      'Layer blur'
    )
    await expect(radius).toBeVisible()
    await effects.getByRole('button', { name: 'Remove effect' }).click()
    await expect.poll(radii).toEqual([])
    await expect(effects.locator('[data-slot="effect-settings"]')).toHaveCount(0)
  })
})
