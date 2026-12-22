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

test('the web editor opens the list its address names', async ({ page }) => {
  await page.goto('/files/storage')
  const home = page.getByTestId('recent-files-home')
  await expect(home.getByTestId('home-files-heading')).toHaveText('Cloud storage')
  await expect(page).toHaveURL(/\/files\/storage$/)
})
