import { expect, test } from '@playwright/test'

import { AgentCanvas } from '#tests/helpers/chat/agent-canvas'
import { ChatHarness } from '#tests/helpers/chat/harness'
import { HeldDrawing } from '#tests/helpers/chat/held-drawing'
import { routeModelCatalog, routeVisionModel } from '#tests/helpers/chat/providers'
import {
  collaborationErrors,
  connect,
  createPeer,
  share,
  startRelay,
  type Peer
} from '#tests/helpers/collab/room'

const scenario = {
  jsx: '<Frame name="Shared card" w={280} h={180} bg="#20242f" p={20}><Text size={24} color="#ffffff">Streaming preview</Text></Frame>',
  placement: { x: 80, y: 80 },
  holdAfter: ['>Streaming']
}

test("collaborators see the AI chat's streamed JSX on their own canvas before it commits", async ({
  browser
}) => {
  test.setTimeout(90_000)
  const relay = await startRelay()
  let host: Peer | null = null
  let guest: Peer | null = null
  try {
    host = await createPeer(browser, 'Host', relay.url)
    guest = await createPeer(browser, 'Guest', relay.url)
    await share(host)
    await connect(guest)
    await expect
      .poll(() => host?.page.evaluate(() => window.kalka?.test?.collab?.peerCount()))
      .toBe(1)

    await routeModelCatalog(host.page)
    await routeVisionModel(host.page)
    const chat = new ChatHarness(host.page)
    await chat.configureOpenRouter('sk-or-test-key-12345')
    const guestCanvas = new AgentCanvas(guest.page)
    const drawing = await HeldDrawing.start(chat, scenario)
    try {
      // Mid-stream, the guest draws the card from the streamed JSX, though nothing is committed.
      await expect.poll(() => guestCanvas.preview()).not.toBe('')
      expect((await guestCanvas.document()).children).toEqual([])

      // Once the tool runs, the preview gives way to the committed card on both screens.
      await drawing.commit()
      await expect.poll(() => guestCanvas.preview()).toBe('')
      await expect.poll(async () => (await guestCanvas.document()).children.length).toBe(1)
      expect(collaborationErrors(host)).toEqual([])
      expect(collaborationErrors(guest)).toEqual([])
    } finally {
      await drawing.dispose()
    }
  } finally {
    await host?.context.close()
    await guest?.context.close()
    await relay.close()
  }
})
