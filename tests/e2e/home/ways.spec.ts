import { expect, test } from '#tests/e2e/fixtures'

test('the other ways to start open from the keyboard and keep every one of them', async ({
  browser,
  baseURL
}) => {
  const context = await browser.newContext({ baseURL })
  const page = await context.newPage()
  await page.goto('/?recent-files')
  const ways = page.getByRole('button', { name: 'Other ways to start' })
  const panel = page.getByTestId('home-ways-panel')

  await ways.press('Enter')
  await expect(
    panel.getByRole('group', { name: 'Start with a size' }).getByRole('button')
  ).toHaveCount(6)
  for (const way of ['import-figma', 'import-claude-design', 'paste-html', 'open-url', 'join-room'])
    await expect(panel.getByTestId(`home-${way}`)).toBeVisible()

  // A room's own popover stands over the panel, which stays behind it.
  await panel.getByTestId('home-join-room').click()
  await expect(page.getByTestId('home-join-room-input')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('home-join-room-input')).toBeHidden()
  await expect(panel).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(ways).toBeFocused()

  await ways.press('Enter')
  await panel.getByTestId('home-preset-mobile').click()
  await expect(page.getByTestId('recent-files-home')).toBeHidden()
  await context.close()
})
