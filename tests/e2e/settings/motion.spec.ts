import { browserHolding, PREFERENCES } from '#tests/helpers/editor/browser-state'
import { expect, test } from '#tests/helpers/editor/settings'

const DAMAGED = [
  { was: 'missing', appearance: undefined },
  { was: 'empty', appearance: null },
  { was: 'unknown', appearance: { animations: 'invalid' } }
]

for (const { was, appearance } of DAMAGED) {
  test.describe(`animations kept by an older version, now ${was}`, () => {
    test.use({
      contextOptions: { reducedMotion: 'no-preference' },
      storageState: browserHolding({ [PREFERENCES]: { version: 1, appearance } })
    })

    test('play as they do by default', async ({ settings }) => {
      await expect(settings.page.locator('html')).toHaveAttribute('data-motion', 'full')
    })
  })
}

test('animations follow the system until they are turned off here', async ({ page, settings }) => {
  const app = page.locator('html')
  const animations = settings.choice('Animations')
  for (const [reducedMotion, motion] of [
    ['no-preference', 'full'],
    ['reduce', 'off'],
    ['no-preference', 'full']
  ] as const) {
    await page.emulateMedia({ reducedMotion })
    await expect(app).toHaveAttribute('data-motion', motion)
  }

  await settings.open()
  await settings.pick(animations, 'Off')
  await expect(app).toHaveAttribute('data-motion', 'off')
  await expect(settings.window).toHaveCSS('animation-name', 'none')

  await settings.reload()
  await expect(app).toHaveAttribute('data-motion', 'off')
  await settings.pick(animations, 'Follow system')
  await expect(app).toHaveAttribute('data-motion', 'full')
})
