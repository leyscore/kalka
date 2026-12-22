import { AgentCanvas } from '#tests/helpers/chat/agent-canvas'
import { ChatHarness } from '#tests/helpers/chat/harness'
import { HeldDrawing } from '#tests/helpers/chat/held-drawing'
import { routeModelCatalog, routeVisionModel } from '#tests/helpers/chat/providers'
import { expect, test } from '#tests/helpers/editor/room'

test.describe.configure({ timeout: 90_000 })

const scenario = {
  jsx: '<Frame name="Shared card" w={280} h={180} bg="#20242f" p={20}><Text size={24} color="#ffffff">Streaming preview</Text></Frame>',
  placement: { x: 80, y: 80 },
  holdAfter: ['>Streaming']
}

test('what the agent of one person is drawing shows to the others before it is there', async ({
  company
}) => {
  const { host, guest } = await company.pair()
  await routeModelCatalog(host.page)
  await routeVisionModel(host.page)
  const chat = new ChatHarness(host.page)
  await chat.configureOpenRouter('sk-or-test-key-12345')
  const canvases = [host, guest].map(({ page }) => new AgentCanvas(page))
  const layers = async () => (await new AgentCanvas(guest.page).document()).children

  // The answer stops halfway through the card: both see it, and neither document holds it.
  const drawing = await HeldDrawing.start(chat, scenario)
  try {
    for (const canvas of canvases) await expect.poll(() => canvas.preview()).not.toBe('')
    expect(await layers()).toEqual([])

    // The rest of it comes, and the card itself takes the place of its preview.
    await drawing.commit()
    await expect.poll(async () => (await layers()).length).toBe(1)
    for (const canvas of canvases) await expect.poll(() => canvas.preview()).toBe('')
  } finally {
    await drawing.dispose()
  }
})
