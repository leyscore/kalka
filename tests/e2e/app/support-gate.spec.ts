import { expect, test } from '@playwright/test'

test.describe('browser support gate', () => {
  test('explains a missing baseline feature instead of booting into a blank window', async ({
    page
  }) => {
    await page.addInitScript(() => {
      // Playwright's Chromium is above the baseline, so remove one sentinel
      // feature to simulate an engine that cannot run the app.
      Reflect.deleteProperty(String.prototype, 'isWellFormed')
    })
    await page.goto('/')

    const notice = page.getByRole('alert')
    await expect(notice.getByRole('heading', { level: 1 })).toHaveText(
      'A required browser feature is unavailable'
    )
    await expect(notice).toContainText('String.prototype.isWellFormed')
    await expect(notice.getByRole('link', { name: 'System requirements' })).toHaveAttribute(
      'href',
      'https://github.com/leyscore/kalka/blob/main/packages/docs/getting-started.md#system-requirements'
    )

    const report = notice.getByRole('link', { name: 'Report a problem' })
    const href = new URL((await report.getAttribute('href')) ?? '')
    expect(href.pathname).toBe('/leyscore/kalka/issues/new')
    expect(href.searchParams.get('template')).toBe('bug_report.yml')
    expect(href.searchParams.get('platform')).toBe('Web (kalka.design)')
    expect(href.searchParams.get('logs')).toContain('Missing: String.prototype.isWellFormed')

    await notice.getByText('Details', { exact: true }).click()
    await expect(notice.locator('pre')).toContainText('User agent:')
    await expect(page.locator('canvas')).toHaveCount(0)
  })

  test('replaces a blank window with a boot failure notice when the app cannot load', async ({
    page
  }) => {
    await page.addInitScript(() => {
      // Keep every sentinel intact but break an API the app needs while
      // booting, so the failure surfaces after the gate has passed.
      Object.defineProperty(window, 'history', {
        configurable: true,
        get() {
          throw new TypeError('history is unavailable')
        }
      })
    })
    await page.goto('/')

    const notice = page.getByRole('alert')
    await expect(notice.getByRole('heading', { level: 1 })).toHaveText("Kalka couldn't start")
    await expect(notice).toContainText('Chrome 111')
    await notice.getByText('Details', { exact: true }).click()
    await expect(notice.locator('pre')).toContainText('history is unavailable')
  })

  test('reports a component that fails while rendering the first route', async ({ page }) => {
    await page.addInitScript(() => {
      // The editor store mints node ids inside component setup, so this
      // fails through Vue's error handler rather than module evaluation.
      Object.defineProperty(crypto, 'getRandomValues', {
        configurable: true,
        value() {
          throw new TypeError('getRandomValues is unavailable')
        }
      })
    })
    await page.goto('/')

    const notice = page.getByRole('alert')
    await expect(notice.getByRole('heading', { level: 1 })).toHaveText("Kalka couldn't start")
    await notice.getByText('Details', { exact: true }).click()
    await expect(notice.locator('pre')).toContainText('getRandomValues is unavailable')
  })
})

test('a load that stalls says so over the splash and reloads in one click', async ({ page }) => {
  await page.clock.install()
  // The app's own file never arrives, as when a connection hangs.
  await page.route('**/src/boot.ts*', () => undefined)
  await page.goto('/', { waitUntil: 'commit' })
  const notice = page.getByRole('status').filter({ hasText: 'taking longer than usual' })
  await expect(page.locator('#boot-stall')).toBeAttached()
  await page.clock.runFor(5_000)
  await expect(notice).toBeHidden()
  await page.clock.runFor(30_000)
  await expect(notice).toBeVisible()

  await page.unroute('**/src/boot.ts*')
  await notice.getByRole('button', { name: 'Reload' }).click()
  await expect(page.locator('#boot-splash')).toHaveCount(0)
  await expect(page.locator('#boot-stall')).toBeHidden()
})
