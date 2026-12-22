import { afterEach, describe, expect, test } from 'bun:test'

import { expectDefined } from '../helpers/assert'
import { FakeServer, publishServer, startBridge, unpublishServer } from '../helpers/fake-server'
import { testSocketPath } from '../helpers/http'

const TOKEN = 'test-reconnect-token'
const CALL = { command: 'test' }

const newSocket = () => expectDefined(testSocketPath(), 'socket path')

type Bridge = Awaited<ReturnType<typeof startBridge>>

/** Calls until one is answered, as an agent that tries again would, and returns that answer. */
async function answerInTime(bridge: Bridge): Promise<unknown> {
  for (let attempt = 0; attempt < 60; attempt++) {
    const answer = await bridge.sendRPC(CALL).catch(() => null)
    if (answer) return answer
    await Bun.sleep(100)
  }
  throw new Error('The bridge did not find the new server')
}

describe.skipIf(process.platform === 'win32')('a stdio bridge whose server goes away', () => {
  afterEach(unpublishServer)

  test('uses the port when nothing listens on the published socket', async () => {
    await using server = await FakeServer.listen({ token: TOKEN, name: 'on a port' })
    await publishServer({ socketPath: newSocket(), authToken: TOKEN, httpPort: server.port })
    using bridge = await startBridge({ reconnectDelayMs: 20 })
    expect(await bridge.sendRPC(CALL)).toMatchObject({ answeredBy: 'on a port' })
  })

  test.each([
    { bridge: 'told its socket', given: true, moves: false },
    { bridge: 'that found the socket itself', given: false, moves: false },
    { bridge: 'that found the socket itself', given: false, moves: true }
  ])(
    'comes back when $bridge (server on a new socket: $moves)',
    async ({ given, moves }) => {
      const socketPath = newSocket()
      await publishServer({ socketPath, authToken: TOKEN })
      await using first = await FakeServer.listen({ socketPath, token: TOKEN, name: 'first' })
      using bridge = await startBridge({
        authToken: TOKEN,
        reconnectDelayMs: 300,
        ...(given ? { socketPath } : {})
      })
      expect(await bridge.sendRPC(CALL)).toMatchObject({ answeredBy: 'first' })

      await first.stop()
      await expect(bridge.sendRPC(CALL)).rejects.toThrow()

      const next = moves ? newSocket() : socketPath
      if (moves) await publishServer({ socketPath: next, authToken: TOKEN })
      await using _second = await FakeServer.listen({
        socketPath: next,
        token: TOKEN,
        name: 'second'
      })
      expect(await answerInTime(bridge)).toMatchObject({ answeredBy: 'second' })
    },
    15_000
  )

  test('stays with the socket it was told, whatever is published', async () => {
    const [told, published] = [newSocket(), newSocket()]
    await using first = await FakeServer.listen({ socketPath: told, token: TOKEN, name: 'told' })
    await using _other = await FakeServer.listen({
      socketPath: published,
      token: TOKEN,
      name: 'published'
    })
    await publishServer({ socketPath: published, authToken: TOKEN })
    using bridge = await startBridge({
      socketPath: told,
      authToken: TOKEN,
      reconnectDelayMs: 300
    })
    expect(await bridge.sendRPC(CALL)).toMatchObject({ answeredBy: 'told' })

    await first.stop()
    await using _back = await FakeServer.listen({ socketPath: told, token: TOKEN, name: 'back' })
    expect(await answerInTime(bridge)).toMatchObject({ answeredBy: 'back' })
  }, 15_000)
})
