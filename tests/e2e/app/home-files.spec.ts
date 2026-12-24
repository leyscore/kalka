import { expect, test } from '#tests/e2e/fixtures'
import { browserHolding, PREFERENCES } from '#tests/helpers/editor/browser-state'

const local = ['Landing', 'Roadmap'].map((name, index) => ({
  id: `local:/designs/${name}.fig`,
  kind: 'local',
  path: `/designs/${name}.fig`,
  name,
  updatedAt: new Date(Date.UTC(2026, 10, 20 - index)).toISOString()
}))
// A file from a Kalka server, opened between the two local ones.
const opened = [
  local[0],
  {
    id: 'server:https://team.example:pricing',
    kind: 'server',
    serverURL: 'https://team.example',
    documentId: 'pricing',
    name: 'Pricing',
    updatedAt: new Date(Date.UTC(2026, 10, 19, 12)).toISOString()
  },
  local[1]
]

test.use({
  storageState: browserHolding({
    [PREFERENCES]: {
      version: 1,
      onboarding: { aiSetup: 'done', welcome: 'done', tour: 'done' }
    },
    'kalka:recent-documents': opened
  })
})

test('Home shows the recent files from every place, the last one first', async ({ page }) => {
  await page.goto('/?recent-files')

  const home = page.getByTestId('recent-files-home')
  await expect(home.getByRole('heading', { name: 'Recent', exact: true })).toBeVisible()
  await expect(home.locator('[data-slot="document-entry"]').first()).toContainText('Landing')
  await expect(home.getByRole('button', { name: /^Pricing/ })).toBeVisible()
  await expect(home.getByRole('button', { name: /^Roadmap/ })).toBeVisible()
  await expect(home.getByRole('button', { name: 'Open the sample file' })).toBeVisible()
})

test('in the list, a file is one line with its menu inside it', async ({ page }) => {
  await page.goto('/?recent-files')
  const home = page.getByTestId('recent-files-home')
  await home.getByRole('button', { name: 'List view' }).click()

  const rows = home.locator('[data-slot="document-entry"]')
  await expect(rows).toHaveCount(3)
  const [landing, pricing] = [
    rows.filter({ hasText: 'Landing' }),
    rows.filter({ hasText: 'Pricing' })
  ]
  const menu = landing.getByRole('button', { name: 'Actions for Landing' })
  const [row, dots] = [await landing.boundingBox(), await menu.boundingBox()]
  if (!row || !dots) throw new Error('The row and its menu are not drawn')
  expect(row.height).toBeLessThan(48)
  expect(row.x + row.width - (dots.x + dots.width)).toBeGreaterThanOrEqual(4)

  // A file without a menu keeps its date in the same column.
  const end = async (entry: typeof landing) => {
    const box = await entry.locator('[data-slot="metadata"]').boundingBox()
    return box && Math.round(box.x + box.width)
  }
  expect(await end(pricing)).toBe(await end(landing))

  await menu.click()
  await expect(page.getByRole('menuitem', { name: 'Duplicate', exact: true })).toBeVisible()
})

test('each place in the sidebar lists its files at its own address', async ({ page }) => {
  await page.goto('/?recent-files')
  const home = page.getByTestId('recent-files-home')
  const sidebar = page.getByTestId('shell-sidebar')

  await sidebar.getByRole('button', { name: 'Cloud storage' }).click()
  await expect(page).toHaveURL(/\/files\/storage\?recent-files/)
  await expect(home.getByRole('heading', { name: 'Cloud storage' })).toBeVisible()
  await expect(home.getByText('This workspace needs a storage. Set one up first.')).toBeVisible()
  await expect(home.getByRole('button', { name: /^Landing/ })).toHaveCount(0)

  await sidebar.getByRole('button', { name: 'Local files' }).click()
  await expect(page).toHaveURL(/\/files\/recent\?recent-files/)
  await expect(home.getByRole('button', { name: /^Landing/ })).toBeVisible()
  await expect(home.getByRole('button', { name: /^Pricing/ })).toHaveCount(0)

  await sidebar.getByRole('button', { name: 'Home' }).click()
  await expect(page).toHaveURL(/\/\?recent-files/)
  await expect(home.getByRole('heading', { name: 'Recent', exact: true })).toBeVisible()
})

test('the sidebar folds from its top right, and opens again from its top', async ({ page }) => {
  await page.goto('/?recent-files')
  const sidebar = page.getByTestId('shell-sidebar')
  const toggle = page.getByTestId('shell-sidebar-toggle')
  const box = async (part: typeof sidebar) => {
    const bounds = await part.boundingBox()
    if (!bounds) throw new Error('Not on screen')
    return { ...bounds, right: bounds.x + bounds.width }
  }

  const [open, button] = [await box(sidebar), await box(toggle)]
  expect(open.right - button.right).toBeLessThan(20)
  expect(button.y - open.y).toBeLessThan(40)

  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect.poll(async () => (await box(sidebar)).width).toBeLessThan(70)
  const [folded, kept] = [await box(sidebar), await box(toggle)]
  expect(kept.right).toBeLessThan(folded.right)
  expect(kept.y - folded.y).toBeLessThan(80)

  await toggle.click()
  await expect.poll(async () => (await box(sidebar)).width).toBeGreaterThan(200)
})

test('the web editor opens the list its address names', async ({ page }) => {
  await page.goto('/files/storage')
  const home = page.getByTestId('recent-files-home')
  await expect(home.getByTestId('home-files-heading')).toHaveText('Cloud storage')
  await expect(page).toHaveURL(/\/files\/storage$/)
})

test('the first steps of the sample file read whole in a small window', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('kalka-locale', 'fr'))
  await page.setViewportSize({ width: 1080, height: 720 })
  await page.goto('/?recent-files')

  const step = page.getByRole('button', { name: 'Chaque calque est du code' })
  await expect(step).toBeVisible()
  const cut = await step.evaluate((button) => button.scrollWidth > button.clientWidth)
  expect(cut).toBe(false)
})
