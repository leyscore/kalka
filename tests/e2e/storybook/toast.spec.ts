import { expect, test, type Page } from '@playwright/test'

import { openStory } from '#tests/helpers/storybook'

/** Longer than a toast stays by itself. */
const TOAST_LIFE_MS = 3500

async function openToast(page: Page, story: string) {
  await openStory(page, `design-system-feedback-toast--${story}`)
  const toast = page.locator('[data-slot="toast"]')
  const bar = toast.getByRole('progressbar')
  const label = toast.locator('[data-slot="progress-label"]')
  return {
    toast,
    bar,
    press: (name: string) => page.getByRole('button', { name, exact: true }).click(),
    /** The toast measures its work: `percent` of it is done, and the label says how much that is. */
    expectShare: async (percent: number, says?: string) => {
      await expect(toast).toHaveAttribute('data-progress', 'determinate')
      await expect(bar).toHaveAttribute('aria-valuenow', String(percent))
      if (says) await expect(label).toHaveText(says)
    },
    /** The toast works without knowing for how long. */
    expectNoShare: async (says?: string) => {
      await expect(toast).toHaveAttribute('data-progress', 'indeterminate')
      await expect(bar).toBeVisible()
      await expect(bar).not.toHaveAttribute('aria-valuenow', /\d/)
      if (says) await expect(label).toHaveText(says)
    }
  }
}

test('a download of a known size shows how far it is', async ({ page }) => {
  const { toast, bar, expectShare } = await openToast(page, 'download-progress')
  await expectShare(42, '42% · 9.6 MiB of 22.9 MiB')
  await expect(bar).toHaveAttribute('aria-valuemin', '0')
  await expect(bar).toHaveAttribute('aria-valuemax', '100')
  await expect(toast.locator('[data-slot="progress-fill"]')).toHaveAttribute('style', /width: 42%/)
})

test('a download of an unknown size only shows what came in', async ({ page }) => {
  const { expectNoShare } = await openToast(page, 'download-progress-unknown-total')
  await expectNoShare('4.2 MiB downloaded')
})

test('a toast stays as long as its work lasts, then leaves by itself', async ({ page }) => {
  await page.clock.install()
  const { toast, bar, press, expectShare, expectNoShare } = await openToast(
    page,
    'progress-lifecycle'
  )
  await expectShare(0)
  await press('Advance download')
  await expectShare(13, '13% · 2.9 MiB of 22.9 MiB')
  await page.clock.fastForward(TOAST_LIFE_MS)
  await expect(toast).toBeVisible()

  // Once the size is no longer known, the last share must not stay on screen.
  await press('Unknown total')
  await expectNoShare()
  await press('Clear progress')
  await expect(toast).toHaveAttribute('data-progress', 'none')
  await expect(bar).toHaveCount(0)
  await page.clock.fastForward(TOAST_LIFE_MS)
  await expect(toast).toBeHidden()
})

test('work that starts again keeps a toast that was about to leave', async ({ page }) => {
  await page.clock.install()
  const { toast, press, expectShare } = await openToast(page, 'progress-lifecycle')
  await press('Clear progress')
  await expect(toast).toHaveAttribute('data-progress', 'none')
  await press('Reset')
  await expectShare(0)
  await page.clock.fastForward(TOAST_LIFE_MS)
  await expect(toast).toBeVisible()
  await press('Advance download')
  await expectShare(13)
})

test('a toast can offer to undo what it tells', async ({ page }) => {
  const { toast } = await openToast(page, 'with-action')
  await expect(toast).toContainText('Design file moved to Trash.')
  await expect(toast.getByRole('button', { name: 'Undo' })).toBeVisible()
})
