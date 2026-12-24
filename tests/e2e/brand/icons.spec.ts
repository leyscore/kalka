import { expect, test, type Locator } from '@playwright/test'

import { openEditor } from '#tests/helpers/editor/session'
import { wear, type Theme } from '#tests/helpers/editor/theme'

const THEMES: Theme[] = ['light', 'dark']
/** What the artwork is laid on in each theme. */
const SURFACE = { light: '#ffffff', dark: '#282828' }

/** Lays an image on the surface of a theme, larger if asked. */
async function layOn(image: Locator, theme: Theme, size?: number) {
  await image.evaluate(
    (element, { color, scheme, side }) => {
      if (!(element instanceof HTMLElement || element instanceof SVGElement)) return
      element.style.colorScheme = scheme
      element.style.backgroundColor = color
      if (!side) return
      element.setAttribute('width', side)
      element.setAttribute('height', side)
    },
    { color: SURFACE[theme], scheme: theme, side: size ? String(size) : '' }
  )
}

for (const density of [1, 2]) {
  test.describe(`on a ${density}x screen`, () => {
    test.use({ deviceScaleFactor: density })
    /** At this size a single wrong pixel shows. */
    const exactly = { maxDiffPixels: 0, threshold: 0.1, scale: 'device' } as const

    test('the logo of the editor is the same 24 px tile in both themes', async ({ page }) => {
      await openEditor(page)
      const logo = page.getByRole('img', { name: 'Kalka', exact: true })
      for (const theme of THEMES) {
        await wear(page, theme)
        await expect(logo).toHaveAttribute('src', '/brand/app-icon.svg')
        await expect(logo).toHaveCSS('width', '24px')
        await expect(logo).toHaveCSS('height', '24px')
        await expect(logo).toHaveScreenshot(`brand-header-${theme}-${density}x.png`, exactly)
      }
    })

    test('the icon of the browser tab fills its 16 px in both themes', async ({
      page,
      baseURL
    }) => {
      const source = new URL('/brand/favicon.svg', baseURL).href
      await page.setContent(`<img src="${source}" alt="Kalka" width="16" height="16">`)
      const icon = page.getByRole('img', { name: 'Kalka' })
      await icon.evaluate((image: HTMLImageElement) => image.decode())
      for (const theme of THEMES) {
        await page.emulateMedia({ colorScheme: theme })
        await layOn(icon, theme)
        await expect(icon).toHaveScreenshot(`brand-favicon-${theme}-${density}x.png`, exactly)
      }
    })
  })
}

test('the K is drawn in ink on paper, and in paper on ink', async ({ page }) => {
  const mark = page.locator('svg')
  await page.goto('/brand/mark.svg')
  await expect(mark).toHaveScreenshot('brand-mark.png')
  await page.goto('/brand/mark-dark.svg')
  await layOn(mark, 'dark')
  await expect(mark).toHaveScreenshot('brand-mark-dark.png')
})

test('the app icon stands on a light and on a dark surface', async ({ page }) => {
  await page.goto('/brand/app-icon.svg')
  const icon = page.locator('svg').first()
  for (const theme of THEMES) {
    await layOn(icon, theme, 128)
    await expect(icon).toHaveScreenshot(`brand-app-icon-${theme}.png`)
  }
})

test('every icon the page declares is served as an image', async ({ page, request }) => {
  await page.goto('/?test')
  const declared = await page
    .locator('link[rel="icon"], link[rel="apple-touch-icon"]')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''))
  for (const icon of ['/favicon.ico', '/brand/favicon.svg', '/apple-touch-icon.png']) {
    expect(declared).toContain(icon)
  }
  for (const path of declared) {
    const answer = await request.get(path)
    expect(answer.ok(), path).toBe(true)
    // The server answers 200 with index.html for a path it does not have.
    expect(answer.headers()['content-type'], path).toContain('image/')
  }
  // The build adds the only manifest; the development server has none.
  expect(await page.locator('link[rel="manifest"]').count()).toBeLessThanOrEqual(1)
})
