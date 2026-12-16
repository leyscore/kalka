import { expect, test } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'

// A fresh install, without `?test`, so the welcome shows as it does for a new person.
test.use({ storageState: { cookies: [], origins: [] } })

test('the welcome asks about the person step by step and keeps the answers', async ({ page }) => {
  await page.goto('/')
  await new CanvasHelper(page).waitForInit()
  const welcome = page.getByTestId('welcome')
  await expect(welcome).toBeVisible()
  await expect(page).toHaveURL(/\/welcome$/)

  await welcome.getByTestId('welcome-name').fill('Ada')
  await welcome.getByTestId('welcome-next').click()

  await expect(welcome.getByRole('heading', { level: 2 })).toContainText('Ada')
  const designer = welcome.getByRole('button', { name: 'Designer', exact: true })
  await designer.click()
  await expect(designer).toHaveAttribute('aria-pressed', 'true')
  await welcome.getByRole('button', { name: '2 to 10', exact: true }).click()
  await welcome.getByTestId('welcome-next').click()

  // The AI step lists the agents Kalka works with; the browser can only point to the app.
  await expect(welcome.getByTestId('welcome-agents')).toContainText('Claude Code')
  await welcome.getByTestId('welcome-later').click()

  // The browser dictates with its own model: nothing to download, just how to try it.
  await expect(welcome.getByTestId('welcome-models')).toHaveCount(0)
  await welcome.getByTestId('welcome-next').click()

  await expect(welcome.getByTestId('welcome-summary')).toContainText('Designer')
  await welcome.getByTestId('welcome-finish').click()
  await expect(welcome).toHaveCount(0)
  await expect(page).not.toHaveURL(/\/welcome/)

  // The welcome has an address; opened again, it shows what was answered.
  await page.goto('/welcome')
  await new CanvasHelper(page).waitForInit()
  await expect(welcome.getByTestId('welcome-name')).toHaveValue('Ada')
  await welcome.getByTestId('welcome-next').click()
  await expect(designer).toHaveAttribute('aria-pressed', 'true')
  await expect(welcome.getByRole('button', { name: '2 to 10', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
})

test('Back on a step returns to the one before it', async ({ page }) => {
  await page.goto('/')
  await new CanvasHelper(page).waitForInit()
  const welcome = page.getByTestId('welcome')
  await welcome.getByTestId('welcome-name').fill('Ada')
  await welcome.getByTestId('welcome-next').click()
  await welcome.getByTestId('welcome-back').click()
  await expect(welcome.getByTestId('welcome-name')).toHaveValue('Ada')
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

test('Skip setup leaves the welcome from any step', async ({ page }) => {
  await page.goto('/')
  await new CanvasHelper(page).waitForInit()
  const welcome = page.getByTestId('welcome')
  await welcome.getByTestId('welcome-next').click()
  await welcome.getByTestId('welcome-next').click()
  await expect(welcome.getByTestId('welcome-agents')).toBeVisible()
  await welcome.getByTestId('welcome-skip').click()
  await expect(welcome).toHaveCount(0)
  await expect(page).not.toHaveURL(/\/welcome/)
})
