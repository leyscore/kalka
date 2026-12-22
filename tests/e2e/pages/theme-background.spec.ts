import { expect, test, type Page } from '@playwright/test'

// Recorded in Figma desktop 126. These specs open the app without `useEditor`, which keeps the
// other specs on the light page.
const FIGMA_PAGE = { dark: 0x1e / 255, light: 0xf5 / 255 }

async function waitForDocument(page: Page) {
  await page.getByTestId('canvas-element').and(page.locator('[data-ready="1"]')).waitFor()
  await page.locator('#boot-splash').waitFor({ state: 'detached' })
}

/** The grey of the open page, which has the same red, green and blue. */
async function expectPageGrey(page: Page, grey: number) {
  const color = await page.evaluate(() => window.kalka?.getStore?.()?.state.pageColor)
  for (const channel of ['r', 'g', 'b'] as const) expect(color?.[channel]).toBeCloseTo(grey, 2)
}

test('a new document and its new pages take the dark page in the dark theme', async ({ page }) => {
  await page.goto('/')
  await waitForDocument(page)
  await expectPageGrey(page, FIGMA_PAGE.dark)

  await page.getByTestId('pages-add').click()
  await expect(page.getByTestId('pages-row')).toHaveCount(2)
  await expectPageGrey(page, FIGMA_PAGE.dark)
})

test('the light theme starts documents on the light page', async ({ page }) => {
  await page.goto('/')
  await waitForDocument(page)
  const themeModule = '/src/app/shell/theme.ts'
  await page.evaluate(async (path) => (await import(path)).setAppTheme('light'), themeModule)

  // The app remembers the theme and starts the next document in it.
  await page.reload()
  await waitForDocument(page)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expectPageGrey(page, FIGMA_PAGE.light)
})
