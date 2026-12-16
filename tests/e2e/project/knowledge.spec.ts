import { expect, test } from '#tests/helpers/chat/fixture'

/** Above the conversation, a line says what Kalka knows about the project and opens it. */
test('the chat says what Kalka knows and opens the Project panel', async ({
  configuredChat: chat
}) => {
  const line = chat.page.getByTestId('project-knowledge')
  await expect(line).toHaveAttribute('data-empty', 'true')

  await line.click()
  const panel = chat.page.getByTestId('project-panel')
  await expect(panel).toBeVisible()
  const rule = panel.getByTestId('project-rule-input')
  await rule.fill('Never a purple gradient')
  await rule.press('Enter')

  await chat.page.getByTestId('properties-tab-ai').click()
  await expect(line).not.toHaveAttribute('data-empty')
  await expect(line).toContainText('1')
})
