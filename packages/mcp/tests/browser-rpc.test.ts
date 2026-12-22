import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'

import { WebSocket, WebSocketServer } from 'ws'

import { createBrowserRPCBridge, type BrowserRPCBridge } from '../src/browser-rpc'
import { expectSoon } from './helpers/running-server'

const TOKEN = 'test-bridge-token'
const CALL = { command: 'get_current_page' }

type Message = Record<string, unknown> & { type: string; id: string }

/** The far end of a socket the bridge holds: an app or a client, as a test plays it. */
class Peer {
  readonly heard: Message[] = []

  constructor(readonly ws: WebSocket) {
    ws.on('message', (raw: Buffer) => this.heard.push(JSON.parse(raw.toString())))
  }

  say(message: unknown): void {
    this.ws.send(typeof message === 'string' ? message : JSON.stringify(message))
  }

  /** The first message of a type, whether it has come already or not. */
  async hears(type: string): Promise<Message> {
    let found: Message | undefined
    await expectSoon(() => {
      found = this.heard.find((message) => message.type === type)
      return found !== undefined
    }, `a "${type}" message`)
    return found as Message
  }

  async hangsUp(): Promise<void> {
    this.ws.close()
    await once(this.ws, 'close')
  }
}

describe('the bridge between callers and the app', () => {
  let bridge: BrowserRPCBridge
  let sockets: WebSocketServer

  /** Starts over with a bridge that hands every socket opened to it, as the server does. */
  function openBridge(appWaitTimeoutMs?: number) {
    bridge = createBrowserRPCBridge({
      authToken: TOKEN,
      onConnectionChange: () => undefined,
      appWaitTimeoutMs
    })
  }

  beforeEach(async () => {
    openBridge()
    sockets = new WebSocketServer({ host: '127.0.0.1', port: 0 })
    sockets.on('connection', (ws) => {
      const { receive, leave } = bridge.connect(ws)
      ws.on('message', (raw: Buffer) => receive(raw.toString()))
      ws.on('close', leave)
    })
    await once(sockets, 'listening')
  })

  afterEach(() => {
    bridge.close()
    for (const ws of sockets.clients) ws.terminate()
    sockets.close()
  })

  /** Opens a socket, which the bridge greets by asking the app to register. */
  async function join(): Promise<Peer> {
    const { port } = sockets.address() as { port: number }
    const peer = new Peer(new WebSocket(`ws://127.0.0.1:${port}`))
    await peer.hears('register')
    return peer
  }

  async function joinAsApp(): Promise<Peer> {
    const app = await join()
    app.say({ type: 'register', token: TOKEN })
    await expectSoon(() => bridge.isConnected(), 'the app to be registered')
    return app
  }

  /** A client with the token, such as a stdio bridge. Its own call shows that it was let in. */
  async function joinAsClient(app: Peer): Promise<Peer> {
    const client = await join()
    client.say({ type: 'auth', token: TOKEN })
    client.say({ type: 'request', id: 'hello', command: 'hello' })
    const { id } = await app.hears('request')
    app.say({ type: 'response', id, ok: true })
    await client.hears('response')
    app.heard.length = 0
    return client
  }

  async function appLeaves(app: Peer): Promise<void> {
    await app.hangsUp()
    await expectSoon(() => !bridge.isConnected(), 'the app to be gone')
  }

  /** Whether a call is still open after a while. It must have a handler before it can fail. */
  async function staysOpen(call: Promise<unknown>, ms: number): Promise<boolean> {
    const settled = call.then(
      () => false,
      () => false
    )
    return Promise.race([settled, Bun.sleep(ms).then(() => true)])
  }

  test('gives up the calls of an app when another takes its place', async () => {
    await joinAsApp()
    const failure = bridge.sendRPC(CALL).catch(String)
    const next = await join()
    next.say({ type: 'register', token: TOKEN })
    expect(await failure).toBe('Error: Browser reconnected')
  })

  test('keeps new calls waiting after the app has left', async () => {
    await appLeaves(await joinAsApp())
    expect(await staysOpen(bridge.sendRPC(CALL), 500)).toBe(true)
  })

  test('sends waiting calls to the app that comes next', async () => {
    await appLeaves(await joinAsApp())
    const call = bridge.sendRPC(CALL)
    await Bun.sleep(50)

    const next = await joinAsApp()
    const { id, command } = await next.hears('request')
    expect(command).toBe(CALL.command)
    next.say({ type: 'response', id, ok: true, connected: true })
    expect(await call).toEqual({ ok: true, connected: true })
  }, 5_000)

  test('fails a call when no app comes in time', async () => {
    openBridge(50)
    await expect(bridge.sendRPC(CALL)).rejects.toThrow('Kalka app is not connected')
  })

  test.each([
    ['a guessed ID', () => randomUUID()],
    ['the ID of the call', (id: string) => id]
  ])('ignores an answer from a client, though it has %s', async (_label, idFor) => {
    const app = await joinAsApp()
    const client = await joinAsClient(app)
    const call = bridge.sendRPC(CALL)
    const { id } = await app.hears('request')

    client.say({ type: 'response', id: idFor(id), ok: true, forged: true })
    expect(await staysOpen(call, 50)).toBe(true)
    app.say({ type: 'response', id, ok: true, real: true })
    expect(await call).toEqual({ ok: true, real: true })
  })

  test('puts up with broken JSON, but not with messages of the wrong shape', async () => {
    const app = await join()
    app.say('{not json')
    app.say({ type: 'register', token: TOKEN })
    await expectSoon(() => bridge.isConnected(), 'the app to be registered')
    app.say('[]')
    await once(app.ws, 'close')

    const client = await join()
    client.say({ type: 'auth', token: 42 })
    await once(client.ws, 'close')
  })
})
