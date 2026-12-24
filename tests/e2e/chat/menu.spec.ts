import { readFile } from 'node:fs/promises'

import * as v from 'valibot'

import { test, expect } from '#tests/helpers/chat/fixture'

test('on a phone the menu of a conversation stays by its button and on the screen', async ({
  configuredChat: chat,
  page
}) => {
  const screen = { width: 390, height: 844 }
  await chat.ask('Mobile menu conversation')
  await page.setViewportSize(screen)
  await page.getByTestId('mobile-ribbon-ai').click()
  await expect(chat.actions).toBeVisible()
  const button = await chat.actions.boundingBox()
  await chat.actions.click()

  const menu = page.getByRole('menu')
  await expect(menu).toBeInViewport({ ratio: 1 })
  const rightEdge = (box: typeof button) => (box ? box.x + box.width : Number.NaN)
  await expect
    .poll(async () => Math.abs(rightEdge(await menu.boundingBox()) - rightEdge(button)))
    .toBeLessThan(2)
})

test('a conversation is deleted for good, once that is confirmed', async ({
  configuredChat: chat,
  page
}) => {
  await chat.ask('Conversation to keep')
  await chat.newChat()
  await chat.ask('Conversation to delete')
  const dialog = page.getByRole('alertdialog', { name: 'Delete this conversation for good?' })
  const askToDelete = async () => {
    await chat.actions.click()
    await page.getByRole('menuitem', { name: 'Delete' }).click()
    await expect(dialog).toContainText(
      'You will lose “Conversation to delete” and all its messages'
    )
  }

  await askToDelete()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await expect(chat.userMessage()).toContainText('Conversation to delete')

  await askToDelete()
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(dialog).toBeHidden()
  await expect(chat.messages('user')).toHaveCount(0)

  await chat.reloadToHistory()
  await expect(chat.conversation('Conversation to keep')).toBeVisible()
  await expect(chat.conversation('Conversation to delete')).toHaveCount(0)
})

const TraceJSON = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    conversation: v.object({ id: v.string(), title: v.string() }),
    messages: v.array(
      v.object({ message: v.object({ role: v.string(), parts: v.array(v.unknown()) }) })
    ),
    events: v.array(v.object({ name: v.string(), sessionId: v.optional(v.string()) }))
  })
)

test('a conversation saves its raw trace with tool calls and run events', async ({
  configuredChat: chat,
  page
}) => {
  // Without a save picker the browser downloads the file.
  await page.evaluate(() => Reflect.deleteProperty(window, 'showSaveFilePicker'))
  await chat.submit('Create a frame')
  await expect(chat.assistantMessage().getByRole('img', { name: 'Done' })).toBeVisible()

  await page.getByRole('button', { name: 'Conversation actions' }).click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Save trace…' }).click()
  ])

  const path = await download.path()
  const trace = v.parse(TraceJSON, await readFile(path, 'utf8'))
  // Named after the conversation, as other exports are named after their layer or document.
  expect(download.suggestedFilename()).toBe(`${trace.conversation.title} trace.json`)
  expect(trace.messages.map((row) => row.message.role)).toEqual(['user', 'assistant'])
  expect(JSON.stringify(trace.messages[1]?.message.parts)).toContain('"toolCallId"')
  expect(trace.events.map((event) => event.name)).toContain('chat.completed')
  expect(trace.events.every((event) => event.sessionId === trace.conversation.id)).toBe(true)
})
