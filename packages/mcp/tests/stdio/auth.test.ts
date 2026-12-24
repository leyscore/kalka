import { afterEach, describe, expect, test } from 'bun:test'

import { expectDefined } from '../helpers/assert'
import { FakeServer, publishServer, startBridge, unpublishServer } from '../helpers/fake-server'
import { testSocketPath } from '../helpers/http'

const TOKEN = 'test-auto-token'
const CALL = { command: 'test' }

describe.skipIf(process.platform === 'win32')('the token a stdio bridge shows', () => {
  afterEach(unpublishServer)

  /** A server that expects {@link TOKEN}, with a discovery file that names `published`. */
  async function serve({ published = TOKEN, refusals = 0 } = {}) {
    const socketPath = expectDefined(testSocketPath(), 'socket path')
    await publishServer({ socketPath, authToken: published })
    const server = await FakeServer.listen({ socketPath, token: TOKEN, refusals })
    return { server, socketPath }
  }

  test('is the published one, and is read again when the server refuses it', async () => {
    for (const refusals of [0, 1]) {
      const { server, socketPath } = await serve({ refusals })
      await using _server = server
      using bridge = await startBridge({ socketPath })
      expect(await bridge.sendRPC(CALL)).toMatchObject({ call: refusals + 1 })
    }
  }, 10_000)

  test('is the one it was given, over the published one', async () => {
    const { server, socketPath } = await serve({ published: 'something-else' })
    await using _server = server
    using bridge = await startBridge({ socketPath, authToken: TOKEN, reconnectDelayMs: 500 })
    expect(await bridge.sendRPC(CALL)).toMatchObject({ call: 1 })
  }, 10_000)

  test('is not tried twice when it was given and is wrong', async () => {
    const { server, socketPath } = await serve()
    await using _server = server
    using bridge = await startBridge({ socketPath, authToken: 'wrong', reconnectDelayMs: 500 })
    await expect(bridge.sendRPC(CALL)).rejects.toThrow('Unauthorized: check KALKA_MCP_AUTH_TOKEN')
    expect(server.calls).toBe(1)
  }, 10_000)
})
