import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { WebSocket } from 'ws'

import { MCP_AGENT_HEADER, MCP_READ_ONLY_HEADER, MCP_REMOTE_HEADER } from '@kalka/core/constants'

import { isAllowedOrigin, isLoopbackHost } from '../../src/server/guard'
import { DESKTOP_APP_ORIGINS } from '../../src/transport/origins'
import { rawRequest } from '../helpers/http'
import { runServer, type RunningServer } from '../helpers/running-server'

const AUTH_TOKEN = 'test-guard-token'
const APP_ORIGIN = 'kalka-app://app'
const FOREIGN_ORIGIN = 'https://evil.example'

/** Opens a WebSocket with the given headers and reports the handshake's HTTP status. */
function handshakeStatus(port: number, headers: Record<string, string>): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`, { headers })
    ws.once('open', () => {
      ws.close()
      resolve(101)
    })
    ws.once('unexpected-response', (_req, res) => {
      resolve(res.statusCode ?? 0)
      ws.terminate()
    })
    ws.once('error', reject)
  })
}

describe('MCP request guard rules', () => {
  test('accepts loopback hosts and refuses other names', () => {
    const loopback = [undefined, 'localhost', '127.0.0.1:7600', '[::1]:7600', 'mcp.kalka.localhost']
    const elsewhere = ['', 'evil.example', 'evil.example:7600']
    // Names made to look like one of this computer.
    const disguised = ['127.0.0.1.nip.io', 'localhost.evil.example']
    expect(loopback.filter((host) => !isLoopbackHost(host))).toEqual([])
    expect([...elsewhere, ...disguised].filter(isLoopbackHost)).toEqual([])
  })

  test('lets through requests without Origin and from listed origins only', () => {
    expect(isAllowedOrigin(undefined, [])).toBe(true)
    expect(isAllowedOrigin(APP_ORIGIN, DESKTOP_APP_ORIGINS)).toBe(true)
    expect(isAllowedOrigin(FOREIGN_ORIGIN, DESKTOP_APP_ORIGINS)).toBe(false)
    expect(isAllowedOrigin('null', DESKTOP_APP_ORIGINS)).toBe(false)
    expect(isAllowedOrigin(APP_ORIGIN, [])).toBe(false)
  })
})

describe('MCP server request guard', () => {
  let server: RunningServer
  let port = 0

  beforeAll(async () => {
    server = await runServer({ authToken: AUTH_TOKEN, corsOrigin: DESKTOP_APP_ORIGINS })
    port = server.handle.httpPort
  })
  afterAll(() => server[Symbol.asyncDispose]())

  const auth = { authorization: `Bearer ${AUTH_TOKEN}` }

  test('serves requests from programs, which send no Origin', async () => {
    const health = await rawRequest(port, '/health', { headers: auth })
    expect(health.status).toBe(200)
  })

  test('serves the desktop app origin, preflight included', async () => {
    const health = await rawRequest(port, '/health', {
      headers: {
        ...auth,
        origin: APP_ORIGIN
      }
    })
    expect(health.status).toBe(200)

    const preflight = await server.preflight('/health', APP_ORIGIN)
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('access-control-allow-origin')).toBe(APP_ORIGIN)
  })

  test('lets the app page say which agent it calls for', async () => {
    // The app forwards a remote agent's request with these, from its own page.
    const { headers } = await server.preflight('/mcp', APP_ORIGIN, 'POST')
    const allowed = (headers.get('access-control-allow-headers') ?? '').toLowerCase().split(',')
    const sent = [MCP_REMOTE_HEADER, MCP_AGENT_HEADER, MCP_READ_ONLY_HEADER, 'mcp-session-id']
    expect(allowed).toEqual(expect.arrayContaining(sent))
  })

  test('refuses a foreign Origin even with a valid token', async () => {
    for (const path of ['/health', '/rpc', '/mcp']) {
      const response = await rawRequest(port, path, {
        method: 'POST',
        body: { command: 'list_documents', args: {} },
        headers: { ...auth, origin: FOREIGN_ORIGIN }
      })
      expect(response.status).toBe(403)
      expect(response.data).toEqual({ error: 'Origin not allowed' })
    }
    const opaque = await rawRequest(port, '/health', { headers: { origin: 'null' } })
    expect(opaque.status).toBe(403)
  })

  test('refuses CORS preflights from other origins', async () => {
    const preflight = await server.preflight('/mcp', FOREIGN_ORIGIN, 'POST')
    expect(preflight.status).toBe(403)
    expect(preflight.headers.get('access-control-allow-origin')).toBeNull()
  })

  test('refuses a Host that is not loopback, as DNS rebinding sends', async () => {
    const rebound = await rawRequest(port, '/health', {
      headers: {
        ...auth,
        host: `rebind.evil.example:${port}`
      }
    })
    expect(rebound.status).toBe(403)
    expect(rebound.data).toEqual({ error: 'Host not allowed' })

    const portless = await rawRequest(port, '/health', {
      headers: {
        ...auth,
        host: 'mcp.kalka.localhost'
      }
    })
    expect(portless.status).toBe(200)
  })

  test('answers OAuth discovery probes with an empty 404', async () => {
    for (const path of [
      '/.well-known/oauth-protected-resource',
      '/.well-known/oauth-protected-resource/mcp',
      '/.well-known/oauth-authorization-server'
    ]) {
      const response = await fetch(`http://127.0.0.1:${port}${path}`)
      expect(response.status).toBe(404)
      expect(await response.text()).toBe('')
    }
  })

  test('applies the same rules to WebSocket handshakes', async () => {
    expect(await handshakeStatus(port, {})).toBe(101)
    expect(await handshakeStatus(port, { origin: APP_ORIGIN })).toBe(101)
    expect(await handshakeStatus(port, { origin: FOREIGN_ORIGIN })).toBe(403)
    expect(await handshakeStatus(port, { host: 'rebind.evil.example' })).toBe(403)
  })
})

describe('MCP server without configured origins', () => {
  test('refuses every request that carries an Origin', async () => {
    const origin = 'http://localhost:3000'
    await using server = await runServer({ authToken: null })
    expect((await server.rpc('list_documents', {}, { headers: { origin } })).status).toBe(403)
    expect(await handshakeStatus(server.handle.httpPort, { origin })).toBe(403)
  })
})
