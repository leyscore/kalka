import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { expectDefined } from '../helpers/assert'
import { runServer, type RunningServer } from '../helpers/running-server'

describe('MCP sessions over HTTP', () => {
  let server: RunningServer
  beforeAll(async () => {
    server = await runServer()
  })
  afterAll(() => server[Symbol.asyncDispose]())

  async function openSession(): Promise<string> {
    const response = await server.openSession()
    expect(response.status).toBe(200)
    return expectDefined(response.headers.get('mcp-session-id'), 'session id')
  }

  const end = async (session: string, headers: Record<string, string> = {}) => {
    const request = { method: 'DELETE', headers: { 'mcp-session-id': session, ...headers } }
    return (await server.request('/mcp', request)).status
  }

  test('answer a request with JSON rather than a stream', async () => {
    const type = (await server.openSession()).headers.get('content-type')
    expect(type).toContain('application/json')
    expect(type).not.toContain('text/event-stream')
  })

  test('begin only with a POST that initializes one', async () => {
    expect((await server.request('/mcp')).status).toBe(400)
    const put = await server.request('/mcp', { method: 'PUT' })
    expect(put.status).toBe(405)
    expect(put.headers.get('allow')).toBe('GET, POST, DELETE')
  })

  test('are gone after a DELETE', async () => {
    const session = await openSession()
    expect(await end(session)).toBe(200)
    expect(await end(session)).toBe(404)
  })

  test('are gone even after a DELETE the protocol refuses', async () => {
    const session = await openSession()
    expect(await end(session, { 'mcp-protocol-version': 'invalid-version-999' })).toBe(400)
    expect(await end(session)).toBe(404)
  })
})

test('a server holds ten sessions and turns the next client away', async () => {
  await using server = await runServer()
  for (let opened = 0; opened < 10; opened++) await server.client()
  await expect(server.client()).rejects.toThrow('Too many active MCP sessions')
}, 30_000)
