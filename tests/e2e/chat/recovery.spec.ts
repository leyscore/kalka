import { AgentCanvas } from '#tests/helpers/chat/agent-canvas'
import { expect, test } from '#tests/helpers/chat/fixture'

test('unsaved work comes back with the conversation that was open on it', async ({
  configuredChat: chat,
  page
}) => {
  const title = 'Conversation belonging to recovered document'
  const store = await new AgentCanvas(page).store()
  await store.evaluate(async (editor) => {
    editor.createShape('RECTANGLE', 100, 100, 200, 100)
    await editor.persistRecoveryNow()
  })
  await chat.ask(title)
  // Going to another conversation and back makes sure this one is saved.
  await chat.newChat()
  await chat.history.click()
  await chat.conversation(title).click()

  await page.reload()
  await expect(page.getByRole('alertdialog', { name: 'Recover unsaved work' })).toBeVisible()
  await page.getByRole('button', { name: 'Restore', exact: true }).click()
  await chat.chatTab.click()

  await expect(chat.userMessage()).toContainText(title)
  await expect(chat.assistantMessage()).toBeVisible()
  await expect(chat.history).toContainText(title)
})
