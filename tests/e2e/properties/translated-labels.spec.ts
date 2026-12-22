import { readFileSync } from 'node:fs'

import { expect, test, type Page } from '@playwright/test'
import * as v from 'valibot'

import { PanelBench, shadow } from '#tests/helpers/panel'
import { repoPath } from '#tests/helpers/paths'

// Panel labels follow the chosen language, which loads after the panels' modules.

const Catalog = v.record(v.string(), v.unknown())

/** A French catalog's top-level strings. */
function french(catalog: string): Record<string, string> {
  const text = readFileSync(repoPath(`packages/vue/src/i18n/locales/fr/${catalog}.json`), 'utf8')
  const entries = Object.entries(v.parse(v.pipe(v.string(), v.parseJson(), Catalog), text))
  return Object.fromEntries(
    entries.flatMap(([key, value]) => (typeof value === 'string' ? [[key, value]] : []))
  )
}

async function openInFrench(page: Page): Promise<PanelBench> {
  await page.addInitScript(() =>
    // oxlint-disable-next-line kalka/no-direct-storage-access -- Picks the language before the app loads.
    localStorage.setItem('kalka-locale', 'fr')
  )
  return new PanelBench(page).open()
}

test('effect types are named in the chosen language', async ({ page }) => {
  const panels = french('panels')
  const bench = await openInFrench(page)
  await bench.shape('RECTANGLE', [100, 100, 180, 120], { effects: [shadow()] })
  const section = page.getByRole('region', { name: panels.effects, exact: true })
  await section.locator('[data-property="effect-type"]').click()
  await expect(page.getByRole('option', { name: panels.dropShadow, exact: true })).toBeVisible()
  await expect(page.getByRole('option', { name: panels.layerBlur, exact: true })).toBeVisible()
})

test('the image fill picker is named in the chosen language', async ({ page }) => {
  const effects = french('effects')
  const bench = await openInFrench(page)
  await bench.shape('RECTANGLE', [100, 100, 180, 120])
  await page.getByTestId('fill-picker-swatch').first().click()
  await page.getByTestId('fill-picker-tab-image').click()
  const picker = page.locator('[data-picker-content]')
  await expect(picker.getByTestId('fill-picker-choose-image')).toHaveText(effects.chooseImage)
  await picker.getByRole('combobox').last().click()
  for (const key of ['imageFill', 'imageFit', 'imageCrop', 'imageTile'])
    await expect(page.getByRole('option', { name: effects[key], exact: true })).toBeVisible()
})

test('the export button is named in the chosen language', async ({ page }) => {
  const panels = french('panels')
  const bench = await openInFrench(page)
  await bench.shape('RECTANGLE', [100, 100, 180, 120], {
    name: 'Card',
    exportSettings: [{ format: 'png', scale: 1 }]
  })
  await expect(page.getByTestId('export-button')).toHaveText(
    panels.exportLayer.replace('{name}', 'Card')
  )
})
