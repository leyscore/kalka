import { expect, test } from '#tests/helpers/editor/settings'

test("a project's skills are one press away from Settings", async ({ page, settings }) => {
  await settings.open()
  await settings.tab('Skills').click()
  const projects = page.getByTestId('settings-project-skills')
  await expect(projects.locator('[data-slot="settings-row"]')).toHaveCount(1)
  await expect(projects).toContainText('to give it its own skills')

  await projects.getByRole('button', { name: /^Open: / }).click()
  await expect(settings.window).toBeHidden()
  await expect(page.getByTestId('project-panel')).toBeVisible()
  // On the skills themselves, below the brief and the rules.
  await expect(page.getByTestId('instructions-skills')).toBeInViewport({ ratio: 0.9 })
})

test('the skills of another project than the one in front bring it to the front', async ({
  page,
  settings
}) => {
  const front = () => page.evaluate(() => window.kalka?.getStore?.().state.documentName)
  const name = (documentName: string) =>
    page.evaluate((given) => {
      const store = window.kalka?.getStore?.()
      if (store) store.state.documentName = given
    }, documentName)
  await name('First')
  await page.keyboard.press('ControlOrMeta+t')
  await page.getByTestId('home-new-document').click()
  await expect.poll(front).not.toBe('First')
  await name('Second')

  await settings.open()
  await settings.tab('Skills').click()
  await page.getByRole('button', { name: 'Open: First' }).click()
  await expect(page.getByTestId('project-panel')).toBeVisible()
  await expect(settings.window).toBeHidden()
  await expect.poll(front).toBe('First')
  // Still in front once the address has settled.
  await expect(page).not.toHaveURL(/settings/)
  expect(await front()).toBe('First')
})
