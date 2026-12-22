import { test as base, expect, type Locator } from '@playwright/test'

/** What the page shows in place of the app when the app cannot run. */
class Notice {
  constructor(readonly box: Locator) {}

  async expectTitle(title: string): Promise<void> {
    await expect(this.box.getByRole('heading', { level: 1 })).toHaveText(title)
  }

  /** Unfolds the details, for whoever reads the report, which must say `words`. */
  async expectDetails(words: string): Promise<void> {
    const details = this.box.locator('pre')
    await expect(details).toBeHidden()
    await this.box.getByText('Details', { exact: true }).click()
    await expect(details).toBeVisible()
    await expect(details).toContainText(words)
  }

  async addressOf(link: string): Promise<URL> {
    const href = await this.box.getByRole('link', { name: link }).getAttribute('href')
    return new URL(href ?? '')
  }
}

const test = base.extend<{ notice: Notice }>({
  notice: ({ page }, use) => use(new Notice(page.getByRole('alert')))
})

test('a browser that is too old is told what it lacks, instead of an empty window', async ({
  page,
  notice
}) => {
  await page.addInitScript(() => Reflect.deleteProperty(String.prototype, 'isWellFormed'))
  await page.goto('/')

  await notice.expectTitle('A required browser feature is unavailable')
  await expect(notice.box).toContainText('String.prototype.isWellFormed')
  expect((await notice.addressOf('System requirements')).href).toBe(
    'https://github.com/leyscore/kalka/blob/main/packages/docs/getting-started.md#system-requirements'
  )

  const { pathname, searchParams } = await notice.addressOf('Report a problem')
  expect(pathname).toBe('/leyscore/kalka/issues/new')
  expect(Object.fromEntries(searchParams)).toMatchObject({
    template: 'bug_report.yml',
    platform: 'Web (kalka.design)',
    logs: expect.stringContaining('Missing: String.prototype.isWellFormed')
  })

  await notice.expectDetails('User agent:')
  await expect(page.locator('canvas')).toHaveCount(0)
})

test('an app that fails while it loads says so, and why', async ({ page, notice }) => {
  // Nothing the first check looks for: the app itself trips over it.
  await page.addInitScript(() => {
    const get = () => {
      throw new TypeError('history is unavailable')
    }
    Object.defineProperty(window, 'history', { configurable: true, get })
  })
  await page.goto('/')

  await notice.expectTitle("Kalka couldn't start")
  await expect(notice.box).toContainText('Chrome 111')
  await notice.expectDetails('history is unavailable')
})

test('an app whose first screen fails to draw says so, and why', async ({ page, notice }) => {
  // Loading the app draws a number; only setting its first screen up draws bytes, for the id of
  // the document's recovery copy. That failure is Vue's to report.
  await page.addInitScript(() => {
    const draw = crypto.getRandomValues.bind(crypto)
    crypto.getRandomValues = <T extends ArrayBufferView | null>(into: T): T => {
      if (into instanceof Uint8Array) throw new TypeError('getRandomValues is unavailable')
      return draw(into)
    }
  })
  await page.goto('/')

  await notice.expectTitle("Kalka couldn't start")
  await notice.expectDetails('getRandomValues is unavailable')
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
