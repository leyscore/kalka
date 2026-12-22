import { CanvasHelper } from '#tests/helpers/canvas'
import { expect, test } from '#tests/helpers/chat/fixture'
import { transportsIn } from '#tests/helpers/chat/in-page'

test('WebKit shows a reply thinking, then answering, without a page error', async ({
  configuredChat: chat,
  page
}) => {
  const canvas = new CanvasHelper(page)
  const transports = await transportsIn(page)
  const thinking = await transports.evaluateHandle((play) => play.thinkAloud())
  await chat.submit('Inspect the layout')
  await expect(page.locator('[data-slot="chat-reasoning-trigger"]')).toBeVisible()

  await thinking.evaluate((reply) => reply.conclude())
  await expect(chat.assistantMessage()).toContainText('Finished inspecting')
  canvas.assertNoErrors()
})
