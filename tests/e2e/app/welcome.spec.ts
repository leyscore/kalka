import { expect, test, type Page } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'

// A fresh install, without `?test`, so the welcome shows as it does for a new person.
test.use({ storageState: { cookies: [], origins: [] } })

async function firstLaunch(page: Page) {
  await page.goto('/')
  await new CanvasHelper(page).waitForInit()
  return page.getByTestId('welcome')
}

test('in the browser Pebble asks one thing at a time, up to the first design', async ({ page }) => {
  const welcome = await firstLaunch(page)
  await expect(welcome).toBeVisible()
  await expect(page).toHaveURL(/\/welcome$/)
  const asked = welcome.getByRole('heading', { level: 2 })
  const said = welcome.getByTestId('welcome-said')

  // What comes of the conversation is drawn beside it, on a site like any other.
  await expect(welcome.getByText('Atelier Nord')).toBeVisible()
  await expect(asked).toHaveText('Hi, I’m Pebble. And you?')
  await expect(said).toHaveCount(0)
  await welcome.getByTestId('welcome-name').fill('Ada')
  await welcome.getByTestId('welcome-next').click()

  // An answer goes on by itself, and stands above the next question.
  await expect(asked).toHaveText('Nice to meet you, Ada. What do you do?')
  await expect(asked).toBeFocused()
  await expect(said).toHaveText('Ada')
  await welcome.getByRole('button', { name: 'Designer', exact: true }).click()
  await expect(asked).toHaveText('Alone or as a team?')
  await expect(said).toHaveText('Designer')

  // Going back shows the answer given, which can stay as it is.
  await welcome.getByTestId('welcome-back').click()
  await expect(welcome.getByRole('button', { name: 'Designer', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  await welcome.getByTestId('welcome-next').click()

  // A question can be left without an answer.
  await welcome.getByTestId('welcome-later').click()
  await expect(said).toHaveCount(0)
  await welcome.getByTestId('welcome-choices').getByRole('button', { name: 'GitHub' }).click()
  await expect(welcome.getByTestId('welcome-agents')).toBeVisible()
  await expect(said).toHaveText('GitHub')
  await welcome.getByTestId('welcome-later').click()

  // The free library stands switched on, and Continue connects it.
  const inspo = welcome.getByTestId('welcome-libraries').getByRole('switch', { name: 'Inspo' })
  await expect(inspo).toHaveAttribute('aria-checked', 'true')
  // The chat dictates on its own in the browser: there is no voice step after the references.
  await welcome.getByTestId('welcome-next').click()

  await expect(asked).toHaveText('All set. What do we draw first?')
  await expect(said).toHaveText('Inspo')
  await expect(welcome.getByTestId('welcome-skip')).toHaveCount(0)
  await welcome.getByTestId('welcome-finish').click()
  await expect(welcome).toHaveCount(0)
  await expect(page).not.toHaveURL(/\/welcome/)

  // The welcome has an address; opened again, it shows the name.
  await page.goto('/welcome')
  await new CanvasHelper(page).waitForInit()
  await expect(welcome.getByTestId('welcome-name')).toHaveValue('Ada')
})

test('the first design starts from an idea to complete, and waits for an AI to draw it', async ({
  page
}) => {
  const welcome = await firstLaunch(page)
  await welcome.getByTestId('welcome-next').click()
  for (let step = 0; step < 5; step++) await welcome.getByTestId('welcome-later').click()

  const field = welcome.getByTestId('chat-input')
  await welcome.getByRole('button', { name: 'A home page' }).click()
  await expect(field).toHaveValue('A home page for ')
  await expect(field).toBeFocused()
  // One idea takes the place of another, not of the person's own words.
  await welcome.getByRole('button', { name: 'An app screen' }).click()
  await expect(field).toHaveValue('An app screen to ')
  await page.keyboard.type('book a table')
  await welcome.getByTestId('welcome-site').click()
  await expect(field).toHaveValue('An app screen to book a table')

  // Without a model, connecting one comes first and the request stays.
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('ai-setup-dialog')).toBeVisible()
  await expect(field).toHaveValue('An app screen to book a table')
  await expect(welcome).toBeVisible()
})

test('Tab goes round the controls of the welcome, past the illustration', async ({ page }) => {
  const welcome = await firstLaunch(page)
  await expect(welcome.getByTestId('welcome-name')).toBeFocused()
  const stops = [
    ['Tab', 'welcome-next'],
    ['Tab', 'welcome-skip'],
    ['Shift+Tab', 'welcome-next']
  ]
  for (const [key, control] of stops) {
    await page.keyboard.press(key)
    await expect(welcome.getByTestId(control)).toBeFocused()
  }
})

test('leaving the welcome halfway leaves no work to recover', async ({ page }) => {
  const welcome = await firstLaunch(page)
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
  const welcome = await firstLaunch(page)
  await expect(welcome).toBeVisible()
  await page.goBack()
  await expect(welcome).toHaveCount(0)
  await page.reload()
  await new CanvasHelper(page).waitForInit()
  await expect(welcome).toHaveCount(0)
})

test('Back keeps the name typed on the first step', async ({ page }) => {
  const welcome = await firstLaunch(page)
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
  const welcome = await firstLaunch(page)
  await welcome.getByTestId('welcome-skip').click()
  await expect(welcome).toHaveCount(0)
  await expect(page).not.toHaveURL(/\/welcome/)
})

test('a file loading on the first launch stays behind the welcome', async ({ page }) => {
  const welcome = await firstLaunch(page)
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
