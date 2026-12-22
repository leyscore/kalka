import { expect, test } from '#tests/helpers/chat/fixture'
import { transportsIn } from '#tests/helpers/chat/in-page'

test('a new chat connects to its provider with the first message, not before', async ({
  configuredChat: chat,
  page
}) => {
  const transports = await transportsIn(page)
  const seen = await transports.evaluateHandle((play) => play.countConnections())
  const connections = () => seen.evaluate((provider) => provider.connections)

  await chat.newChat()
  await expect(chat.input).toBeVisible()
  await expect(page.getByRole('button', { name: 'New chat', exact: true })).toBeEnabled()
  expect(await connections()).toBe(0)

  await chat.submit('Connect only for this request')
  await expect.poll(connections).toBe(1)
})
