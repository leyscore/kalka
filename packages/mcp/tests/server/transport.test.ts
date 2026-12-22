import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { stat } from 'node:fs/promises'

import * as v from 'valibot'

import { expectDefined } from '../helpers/assert'
import { HealthResponseSchema, rawRequest } from '../helpers/http'
import {
  publishedServer,
  runServer,
  SERVER_TOKEN,
  type RunningServer
} from '../helpers/running-server'

const PROMPT = { type: 'register', token: null }

describe('a server on a port and a Unix socket', () => {
  let server: RunningServer
  beforeAll(async () => {
    server = await runServer()
  })
  afterAll(() => server[Symbol.asyncDispose]())

  test('reports its health on the port', async () => {
    const health = await server.health({ token: null })
    expect(health).toMatchObject({ status: 'no_app', authRequired: true })
    expect(health.version).toBeTruthy()
  })

  test('serves RPC and MCP on the port to callers with the token', async () => {
    expect((await server.rpc('tool', {}, { token: null })).status).toBe(401)
    expect((await server.request('/mcp', { method: 'POST', token: null })).status).toBe(401)
    expect((await server.openSession()).status).toBe(200)
  })

  test.skipIf(process.platform === 'win32')(
    'reports its health on the socket, which only its user may open',
    async () => {
      const socketPath = expectDefined(server.handle.socketPath, 'socket path')
      const { status, data } = await rawRequest(socketPath, '/health')
      expect(status).toBe(200)
      expect(v.parse(HealthResponseSchema, data).version).toBeTruthy()
      expect((await stat(socketPath)).mode & 0o777).toBe(0o600)
    }
  )

  test('publishes how to reach it', async () => {
    const { httpPort, socketPath } = server.handle
    const published = await publishedServer()
    expect(published).toMatchObject({ pid: process.pid, httpPort, socketPath })
    expect(published?.authToken).toBe(SERVER_TOKEN)
    expect(published?.version).toBeTruthy()
  })
})

describe('the socket of a stdio bridge', () => {
  const FIRST_PAGE = { type: 'response', ok: true, result: { name: 'Page 1' } }

  test('carries its requests to the app', async () => {
    await using server = await runServer()
    const app = await server.app()
    const bridge = await server.bridge()
    expect(bridge.greeting).toEqual(PROMPT)
    expect(await bridge.runTool('stdio-1', 'get_current_page')).toMatchObject({
      ...FIRST_PAGE,
      id: 'stdio-1'
    })
    expect(app.requests.at(-1)?.command).toBe('tool')
  })

  test('hears that no app came when the wait is over', async () => {
    await using server = await runServer({ appWaitTimeoutMs: 50 })
    const response = await (await server.bridge()).runTool('no-app', 'get_current_page')
    expect(response).toMatchObject({ type: 'response', id: 'no-app', ok: false })
    expect(response.error).toContain('Kalka app is not connected')
  }, 20_000)

  test('is told when an app attaches later', async () => {
    await using server = await runServer()
    const bridge = await server.bridge()
    expect(bridge.greeting).toEqual(PROMPT)
    const told = bridge.nextGreeting()
    await server.app()
    expect(await told).toEqual(PROMPT)
  })

  test('gets its answer from an app that attaches while it waits', async () => {
    await using server = await runServer()
    const waiting = (await server.bridge()).runTool('early', 'get_current_page')
    await Bun.sleep(500)
    await server.app()
    expect(await waiting).toMatchObject({ ...FIRST_PAGE, id: 'early' })
  }, 20_000)

  test('reaches the app that attached last', async () => {
    await using server = await runServer()
    const first = await server.app()
    await server.until('ok')
    first.close()
    await server.until('no_app')
    const second = await server.app()

    const bridge = await server.bridge()
    expect(await bridge.runTool('later', 'get_current_page')).toMatchObject({
      type: 'response',
      id: 'later',
      ok: true
    })
    expect(second.requests.at(-1)?.command).toBe('tool')
    expect(first.requests).toEqual([])
  }, 10_000)
})
