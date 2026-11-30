import { describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import {
  createRequestAssembler,
  parseRelayMessage,
  RELAY_PART_CHARS,
  relayParts,
  responseMessages,
  rewriteAssetLinks,
  withoutServerRequests,
  type RelayMessage,
  type RelayRequest,
  type RelayResponse
} from '@/app/automation/remote/protocol'
import {
  createRemoteRelay,
  RELAY_REPLACED_CODE,
  RelaySignedOutError,
  type RelaySocket,
  type RemoteRelayStatus
} from '@/app/automation/remote/relay'

class FakeSocket implements RelaySocket {
  sent: string[] = []
  closed: number | null = null
  private listeners = new Map<string, ((event: never) => void)[]>()

  send(data: string): void {
    this.sent.push(data)
  }
  close(code = 1000): void {
    this.closed = code
  }
  addEventListener(type: string, listener: (event: never) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }
  emit(type: 'open' | 'message' | 'close', event: unknown = {}): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event as never)
  }
}

function message(value: unknown): RelayMessage {
  const parsed = parseRelayMessage(JSON.stringify(value))
  if (!parsed) throw new Error('not a relay message')
  return parsed
}

const flush = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0)
  })
const json = <S extends v.GenericSchema>(schema: S, text: string) =>
  v.parse(v.pipe(v.string(), v.parseJson(), schema), text)

describe('relay messages', () => {
  test('only the MCP endpoint and returned files can be reached', () => {
    const head = { type: 'request', id: 'a', method: 'POST', headers: {}, body: '{}' }
    expect(parseRelayMessage(JSON.stringify({ ...head, path: '/mcp' }))).not.toBeNull()
    expect(
      parseRelayMessage(JSON.stringify({ ...head, path: `/assets/${'b'.repeat(32)}.png` }))
    ).not.toBeNull()
    expect(parseRelayMessage(JSON.stringify({ ...head, path: '/health' }))).toBeNull()
    expect(parseRelayMessage(JSON.stringify({ ...head, path: '/assets/../secret' }))).toBeNull()
    expect(parseRelayMessage('not json')).toBeNull()
  })

  test('a request sent in parts comes back whole once its last part arrives', () => {
    const body = 'x'.repeat(RELAY_PART_CHARS * 2 + 10)
    const parts = relayParts(body)
    expect(parts).toHaveLength(3)
    const assembler = createRequestAssembler()
    expect(
      assembler.take(
        message({
          type: 'request',
          id: 'r',
          method: 'POST',
          path: '/mcp',
          headers: { accept: 'application/json' },
          parts: 3
        })
      )
    ).toBeNull()
    expect(assembler.take(message({ type: 'part', id: 'r', index: 2, data: parts[2] }))).toBeNull()
    expect(assembler.take(message({ type: 'part', id: 'r', index: 0, data: parts[0] }))).toBeNull()
    const whole = assembler.take(message({ type: 'part', id: 'r', index: 1, data: parts[1] }))
    expect(whole?.body).toBe(body)
    expect(whole?.headers).toEqual({ accept: 'application/json' })
  })

  test('a long answer is split after its head, a short one is not', () => {
    const short: RelayResponse = { status: 200, headers: {}, body: 'ok', base64: false }
    expect(responseMessages('a', short)).toHaveLength(1)
    const long = { ...short, body: 'y'.repeat(RELAY_PART_CHARS + 1) }
    const sent = responseMessages('a', long).map((text) =>
      json(v.looseObject({ index: v.optional(v.number()) }), text)
    )
    expect(sent[0]).toMatchObject({ type: 'response', id: 'a', parts: 2 })
    expect(sent.slice(1).map((part) => part.index)).toEqual([0, 1])
  })

  test('file links from the local server point at the Kalka server', () => {
    const file = `${'c'.repeat(32)}.png`
    const text = JSON.stringify({
      url: `http://127.0.0.1:7600/assets/${file}`,
      other: 'http://127.0.0.1:7600/mcp'
    })
    const rewritten = rewriteAssetLinks(text, 'https://kalka.example.com', 'user1')
    expect(rewritten).toContain(`https://kalka.example.com/agents/assets/user1/${file}`)
    expect(rewritten).toContain('http://127.0.0.1:7600/mcp')
  })
})

test('an agent relayed here is not offered questions mid-call', () => {
  const initialize = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2025-06-18',
      capabilities: { elicitation: {}, sampling: {}, roots: {} },
      clientInfo: { name: 'agent' }
    }
  })
  const sent = json(
    v.object({ params: v.looseObject({ capabilities: v.unknown(), clientInfo: v.unknown() }) }),
    withoutServerRequests(initialize)
  )
  expect(sent.params.capabilities).toEqual({ roots: {} })
  expect(sent.params.clientInfo).toEqual({ name: 'agent' })
  const call = JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: {} })
  expect(withoutServerRequests(call)).toBe(call)
})

describe('the app end of the relay', () => {
  function setup(forward: (request: RelayRequest) => Promise<RelayResponse>) {
    const sockets: FakeSocket[] = []
    const statuses: RemoteRelayStatus[] = []
    const timers: { run: () => void; ms: number }[] = []
    let refuse = false
    const relay = createRemoteRelay({
      open: async () => {
        if (refuse) throw new RelaySignedOutError('signed out')
        const socket = new FakeSocket()
        sockets.push(socket)
        return socket
      },
      forward,
      onStatus: (status) => statuses.push(status),
      setTimer: (run, ms) => timers.push({ run, ms }),
      clearTimer: () => undefined
    })
    return { relay, sockets, statuses, timers, refuseNext: () => (refuse = true) }
  }

  test('answers each request with what the local server said', async () => {
    const seen: RelayRequest[] = []
    const { relay, sockets, statuses } = setup(async (request) => {
      seen.push(request)
      return {
        status: 200,
        headers: { 'content-type': 'application/json' },
        body: '{"result":1}',
        base64: false
      }
    })
    relay.start()
    await flush()
    sockets[0]?.emit('open')
    expect(statuses.at(-1)).toBe('connected')
    sockets[0]?.emit('message', {
      data: JSON.stringify({
        type: 'request',
        id: 'q1',
        method: 'POST',
        path: '/mcp',
        headers: {},
        body: '{}'
      })
    })
    await flush()
    expect(seen[0]?.path).toBe('/mcp')
    expect(JSON.parse(sockets[0]?.sent[0] ?? '{}')).toMatchObject({
      type: 'response',
      id: 'q1',
      status: 200,
      body: '{"result":1}'
    })
  })

  test('a failing local server answers 502 instead of leaving the agent waiting', async () => {
    const { relay, sockets } = setup(async () => {
      throw new Error('connection refused')
    })
    relay.start()
    await flush()
    sockets[0]?.emit('message', {
      data: JSON.stringify({
        type: 'request',
        id: 'q',
        method: 'POST',
        path: '/mcp',
        headers: {},
        body: '{}'
      })
    })
    await flush()
    expect(JSON.parse(sockets[0]?.sent[0] ?? '{}')).toMatchObject({ id: 'q', status: 502 })
  })

  test('reconnects with a growing delay, and stops when another Kalka takes over', async () => {
    const { relay, sockets, statuses, timers } = setup(async () => ({
      status: 200,
      headers: {},
      body: '',
      base64: false
    }))
    relay.start()
    await flush()
    sockets[0]?.emit('close', { code: 1006 })
    expect(statuses.at(-1)).toBe('retrying')
    expect(timers[0]?.ms).toBe(1000)
    timers[0]?.run()
    await flush()
    sockets[1]?.emit('close', { code: 1006 })
    expect(timers[1]?.ms).toBe(2000)
    timers[1]?.run()
    await flush()
    sockets[2]?.emit('close', { code: RELAY_REPLACED_CODE })
    expect(statuses.at(-1)).toBe('replaced')
    expect(timers).toHaveLength(2)
    // Coming back to the front takes it over again.
    relay.start()
    await flush()
    expect(sockets).toHaveLength(4)
  })

  test('a refused session stops trying until started again', async () => {
    const { relay, statuses, timers, refuseNext } = setup(async () => ({
      status: 200,
      headers: {},
      body: '',
      base64: false
    }))
    refuseNext()
    relay.start()
    await flush()
    expect(statuses.at(-1)).toBe('signed-out')
    expect(timers).toHaveLength(0)
  })

  test('stopping closes the socket and drops what it was answering', async () => {
    let finish: (response: RelayResponse) => void = () => undefined
    const { relay, sockets, statuses } = setup(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    relay.start()
    await flush()
    sockets[0]?.emit('message', {
      data: JSON.stringify({
        type: 'request',
        id: 'q',
        method: 'POST',
        path: '/mcp',
        headers: {},
        body: '{}'
      })
    })
    await flush()
    relay.stop()
    expect(sockets[0]?.closed).toBe(1000)
    expect(statuses.at(-1)).toBe('off')
    finish({ status: 200, headers: {}, body: 'late', base64: false })
    await flush()
    expect(sockets[0]?.sent).toHaveLength(0)
  })
})
