import { expect, test } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'

// A fresh install, without `?test`, so the welcome shows as it does for a new person.
test.use({ storageState: { cookies: [], origins: [] } })

test('in the browser the welcome asks for a name, a role and a source, then ends ready', async ({
  page
}) => {
  await page.goto('/')
  await new CanvasHelper(page).waitForInit()
  const welcome = page.getByTestId('welcome')
  await expect(welcome).toBeVisible()
  await expect(page).toHaveURL(/\/welcome$/)

  await welcome.getByTestId('welcome-name').fill('Ada')
  await welcome.getByTestId('welcome-next').click()
  await expect(welcome.getByRole('heading', { level: 2 })).toHaveText('Nice to meet you, Ada')
  await welcome.getByRole('button', { name: 'Designer', exact: true }).click()
  await welcome.getByTestId('welcome-next').click()

  await welcome.getByTestId('welcome-sources').getByRole('button', { name: 'GitHub' }).click()
  await welcome.getByTestId('welcome-next').click()
  await expect(welcome.getByTestId('welcome-agents')).toBeVisible()
  await welcome.getByTestId('welcome-later').click()

  // The free library stands switched on, and Continue connects it.
  const inspo = welcome.getByTestId('welcome-libraries').getByRole('switch', { name: 'Inspo' })
  await expect(inspo).toHaveAttribute('aria-checked', 'true')
  // The chat dictates on its own in the browser: there is no voice step after the references.
  await welcome.getByTestId('welcome-next').click()

  // The last question fades out as the ready screen covers it.
  await expect(welcome.getByRole('heading', { name: 'All set, Ada' })).toBeVisible()
  await expect(welcome.getByText('Your agent looks for ideas in Inspo.')).toBeVisible()
  // The illustration under it is out of reach.
  await expect(welcome.getByTestId('welcome-skip')).toHaveCount(0)
  await page.keyboard.press('Tab')
  await expect(welcome.getByTestId('welcome-finish')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(welcome.getByTestId('welcome-finish')).toBeFocused()
  await welcome.getByTestId('welcome-finish').click()
  await expect(welcome).toHaveCount(0)
  await expect(page).not.toHaveURL(/\/welcome/)

  // The welcome has an address; opened again, it shows the name.
  await page.goto('/welcome')
  await new CanvasHelper(page).waitForInit()
  await expect(welcome.getByTestId('welcome-name')).toHaveValue('Ada')
})

test('Tab goes round the controls of the welcome, past the illustration', async ({ page }) => {
  await page.goto('/')
  await new CanvasHelper(page).waitForInit()
  const welcome = page.getByTestId('welcome')
  await expect(welcome.getByTestId('welcome-name')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(welcome.getByTestId('welcome-next')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(welcome.getByTestId('welcome-skip')).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(welcome.getByTestId('welcome-next')).toBeFocused()
})

test('leaving the welcome halfway leaves no work to recover', async ({ page }) => {
  await page.goto('/')
  await new CanvasHelper(page).waitForInit()
  const welcome = page.getByTestId('welcome')
  await welcome.getByTestId('welcome-name').fill('Ada')
  await page.evaluate(async () => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Kalka store not initialized')
    await store.persistRecoveryNow()
  })

  await page.reload()
  await new CanvasHelper(page).waitForInit()
  await expect(welcome).toBeVisible()
  await expect(page.getByRole('alertdialog', { name: 'Recover unsaved work' })).toHaveCount(0)
  await expect(page.getByTestId('home-draft')).toHaveCount(0)
})

test('Back leaves the welcome like Skip', async ({ page }) => {
  await page.goto('/')
  await new CanvasHelper(page).waitForInit()
  const welcome = page.getByTestId('welcome')
  await expect(welcome).toBeVisible()
  await page.goBack()
  await expect(welcome).toHaveCount(0)
  await page.reload()
  await new CanvasHelper(page).waitForInit()
  await expect(welcome).toHaveCount(0)
})

test('Back keeps the name typed on the first step', async ({ page }) => {
  await page.goto('/')
  await new CanvasHelper(page).waitForInit()
  const welcome = page.getByTestId('welcome')
  await welcome.getByTestId('welcome-name').fill('Grace')
  await page.goBack()
  await expect(welcome).toHaveCount(0)
  await page.goto('/welcome/')
  await new CanvasHelper(page).waitForInit()
  await expect(welcome.getByTestId('welcome-name')).toHaveValue('Grace')
})

test('a link to Settings on a fresh install opens Settings and keeps the welcome for later', async ({
  page
}) => {
  await page.goto('/settings/server')
  await new CanvasHelper(page).waitForInit()
  await expect(page.getByTestId('app-settings')).toBeVisible()
  await expect(page).toHaveURL(/\/settings\/server$/)
  await expect(page.getByTestId('welcome')).toHaveCount(0)

  await page.goto('/')
  await new CanvasHelper(page).waitForInit()
  await expect(page.getByTestId('welcome')).toBeVisible()
})

test('an address that names nothing opens Home instead of a blank page', async ({ page }) => {
  await page.goto('/nope')
  await new CanvasHelper(page).waitForInit()
  await expect(page).toHaveURL(/\/(welcome)?$/)
})

test('Skip setup leaves the welcome', async ({ page }) => {
  await page.goto('/')
  await new CanvasHelper(page).waitForInit()
  const welcome = page.getByTestId('welcome')
  await welcome.getByTestId('welcome-skip').click()
  await expect(welcome).toHaveCount(0)
  await expect(page).not.toHaveURL(/\/welcome/)
})

test('a file loading on the first launch stays behind the welcome', async ({ page }) => {
  await page.goto('/')
  await new CanvasHelper(page).waitForInit()
  const welcome = page.getByTestId('welcome')
  await expect(welcome).toBeVisible()
  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Kalka store not initialized')
    store.state.preparation = {
      kind: 'document-open',
      phase: 'decoding',
      subject: null,
      detail: 'design.fig',
      progress: null
    }
  })

  const loading = page.getByTestId('canvas-loading')
  await expect(loading).toBeAttached()
  // The layers at the middle of the loading screen, from the front.
  const layers = await loading.evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect()
    return document
      .elementsFromPoint(x + width / 2, y + height / 2)
      .map((layer) => layer.getAttribute('data-test-id'))
      .filter((id) => id === 'welcome' || id === 'canvas-loading')
  })
  expect(layers).toEqual(['welcome', 'canvas-loading'])
})
