import { expect, test } from '@playwright/test'

import { OpenDocuments } from '#tests/helpers/editor/documents'

const WINDOWS = { phone: 390, laptop: 1280 }

for (const [device, width] of Object.entries(WINDOWS)) {
  test(`Home on a ${device} keeps showing files the way they were last shown`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/?recent-files')
    const { home } = new OpenDocuments(page)
    const view = (name: string) => home.getByRole('button', { name: `${name} view`, exact: true })
    const expectShown = async (shown: string, other: string) => {
      await expect(view(shown)).toHaveAttribute('aria-pressed', 'true')
      await expect(view(other)).toHaveAttribute('aria-pressed', 'false')
    }

    await expectShown('Grid', 'List')
    // Choosing the way already shown does not turn it off.
    await view('Grid').click()
    await expectShown('Grid', 'List')

    await view('List').click()
    await expectShown('List', 'Grid')
    await page.reload()
    await expectShown('List', 'Grid')
  })
}
