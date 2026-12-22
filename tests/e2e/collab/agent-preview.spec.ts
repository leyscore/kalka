import { routeModelCatalog } from '#tests/helpers/chat/catalog'
import { ChatHarness } from '#tests/helpers/chat/harness'
import { documentState, previewKey } from '#tests/helpers/chat/render-preview'
import { installRenderStream } from '#tests/helpers/chat/render-stream'
import { routeVisionModel } from '#tests/helpers/chat/vision'
import { expect, test } from '#tests/helpers/editor/room'

test.describe.configure({ timeout: 90_000 })

test('what the agent of one person is drawing shows to the others before it is there', async ({
  company
}) => {
  const { host, guest } = await company.pair()
  await routeModelCatalog(host.page)
  await routeVisionModel(host.page)
  const chat = new ChatHarness(host.page)
  await chat.configureOpenRouter('sk-or-test-key-12345')
  const answer = await installRenderStream(host.page, {
    jsx: '<Frame name="Shared card" w={280} h={180} bg="#20242f" p={20}><Text size={24} color="#ffffff">Streaming preview</Text></Frame>',
    placement: { x: 80, y: 80 },
    pauseAfter: ['>Streaming']
  })
  const drawnBy = (page: typeof host.page) => expect.poll(() => previewKey(page))
  const layers = async () => (await documentState(guest.page)).children

  // The answer stops halfway through the card: both see it, and neither document holds it.
  await chat.submit('Render a card')
  await expect.poll(() => answer.evaluate((stream) => stream.ready())).toBe(true)
  await answer.evaluate((stream) => stream.advance())
  for (const { page } of [host, guest]) await drawnBy(page).not.toBe('')
  expect(await layers()).toEqual([])

  // The rest of it comes, and the card itself takes the place of its preview.
  await answer.evaluate((stream) => stream.complete())
  await expect(chat.assistantMessage()).toContainText('Rendered.')
  await expect.poll(async () => (await layers()).length).toBe(1)
  for (const { page } of [host, guest]) await drawnBy(page).toBe('')

  await answer.evaluate((stream) => stream.dispose())
  await answer.dispose()
})
