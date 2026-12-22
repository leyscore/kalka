import { expect, test } from '#tests/helpers/chat/fixture'
import { agentsIn } from '#tests/helpers/chat/in-page'

test('agents leave a recommended answer, a queue of what waits, and finished screens to review', async ({
  page,
  configuredChat: chat
}) => {
  test.setTimeout(60_000)
  const agents = await agentsIn(page)
  await agents.evaluate((agent) => agent.interview())
  await chat.submit('A page for my coffee roaster')

  await expect(page.getByTestId('agent-questions')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('agent-inbox')).toHaveText('1 to answer')
  await page.getByTestId('agent-inbox').click()
  await expect(page.getByTestId('agent-inbox-list')).toContainText('What is the business?')
  await page.keyboard.press('Escape')

  // The recommended answer comes first, marked, and agreeing with it takes one click.
  const recommended = page.locator('[data-recommended]')
  await expect(page.getByTestId('agent-question-option').first()).toHaveAttribute(
    'data-recommended'
  )
  await expect(recommended).toContainText('A coffee roaster')
  await recommended.click()
  await expect(recommended).toContainText('Warm cream and brown')
  await recommended.click()
  await page.getByTestId('agent-questions-next').click()

  // Once the agent rests, each screen it wrote carries its tag and waits to be reviewed.
  const badges = page.locator('[data-slot="agent-done-badge"]')
  await expect(badges).toHaveCount(2, { timeout: 30_000 })
  await expect(page.getByTestId('agent-inbox')).toHaveText('2 to review')

  // Clicking a tag selects its screen, which reviews it.
  await badges.first().click()
  await expect(badges).toHaveCount(1)
  await expect(page.getByTestId('agent-inbox')).toHaveText('1 to review')

  // Reviewing from the list selects the rest, and the queue goes away.
  await page.getByTestId('agent-inbox').click()
  await page.locator('[data-slot="agent-inbox-finished"]').click()
  await expect(badges).toHaveCount(0)
  await expect(page.getByTestId('agent-inbox')).toHaveCount(0)
})
