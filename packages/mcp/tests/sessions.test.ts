import { afterEach, expect, setSystemTime, test } from 'bun:test'

import { createMCPSessions, type SessionHandler } from '../src/server/sessions'

afterEach(() => setSystemTime())

function manager(closed: string[]) {
  return createMCPSessions({
    serverVersion: '0.0.0',
    registerTools: () => undefined,
    onSessionClosed: (id) => closed.push(id)
  })
}

const HEADERS = {
  'content-type': 'application/json',
  accept: 'application/json, text/event-stream'
}

function post(body: unknown, sessionId?: string): Request {
  return new Request('http://localhost/mcp', {
    method: 'POST',
    headers: sessionId
      ? { ...HEADERS, 'mcp-session-id': sessionId, 'mcp-protocol-version': '2025-06-18' }
      : HEADERS,
    body: JSON.stringify(body)
  })
}

const greeting = {
  clientInfo: { name: 't', version: '1' },
  capabilities: {},
  protocolVersion: '2025-06-18'
}
const initialize = post({ method: 'initialize', params: greeting, id: 1, jsonrpc: '2.0' })

type Sessions = ReturnType<typeof manager>

const CLIENT = { kind: 'mcp', streams: false } as const

async function opened(sessions: Sessions, id: string): Promise<SessionHandler> {
  const session = await sessions.open(CLIENT, id)
  if (typeof session === 'string') throw new Error(session)
  return session
}

/** Opens a session as a client does, with an initialize request. */
async function open(sessions: Sessions, id: string): Promise<void> {
  const answer = await opened(sessions, id)
  expect((await answer(initialize.clone())).ok).toBe(true)
}

test('at the limit, a session idle for a minute gives its place to a new client', async () => {
  const closed: string[] = []
  const sessions = manager(closed)
  const start = new Date('2026-10-15T12:00:00Z')
  setSystemTime(start)
  for (let index = 0; index < 10; index++) await open(sessions, `client-${index}`)
  expect(await sessions.open(CLIENT)).toBe('too_many')

  setSystemTime(new Date(start.getTime() + 2 * 60_000))
  for (let index = 1; index < 10; index++) {
    const answer = sessions.find(`client-${index}`)
    if (!answer) throw new Error(`client-${index} lost its session`)
    await answer(post({ jsonrpc: '2.0', id: 2, method: 'ping' }, `client-${index}`))
  }
  expect(await sessions.open(CLIENT)).toBeFunction()
  expect(closed).toEqual(['client-0'])
  await sessions.closeAll()
})

test('a session whose first request does not initialize it is closed without an agent', async () => {
  const closed: string[] = []
  const sessions = manager(closed)
  const answer = await opened(sessions, 'broken')
  await answer(post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }))
  expect(sessions.find('broken')).toBeNull()
  expect(closed).toEqual([])
  await sessions.closeAll()
})

test('failed initializations do not use up the session limit', async () => {
  const sessions = manager([])
  for (let index = 0; index < 12; index++) {
    const answer = await opened(sessions, `bad-${index}`)
    await answer(post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }))
  }
  await open(sessions, 'good')
  expect(sessions.find('good')).toBeFunction()
  await sessions.closeAll()
})
