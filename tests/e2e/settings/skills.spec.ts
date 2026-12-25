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
