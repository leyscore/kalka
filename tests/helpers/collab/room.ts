import { once } from 'node:events'

import type { Browser, Page } from '@playwright/test'
import { WebSocketServer, type WebSocket } from 'ws'

import { CanvasHelper } from '#tests/helpers/canvas'

/** Several browsers in one room, connected through a relay on this machine. */

export const ROOM_ID = 'e2ecollaborationroom000000000000'
/** For someone who is in two rooms at once. */
export const SECOND_ROOM_ID = 'e2ecollaborationroom111111111111'

/** Someone connected to the relay: their room, and the name they sign with, once they wrote. */
interface Seat {
  room: string
  signature?: string
}

/** Who signed a message, if it is one that is signed. */
function signatureOf(message: string): string | undefined {
  try {
    const { senderId }: { senderId?: string } = JSON.parse(message) ?? {}
    return senderId
  } catch {
    return undefined
  }
}

/** Passes on what each browser says to the others in its room, and says so when one leaves. */
class Relay {
  /** What waits while the relay is paused. */
  private held: (() => void)[] | null = null
  private readonly seats = new Map<WebSocket, Seat>()

  constructor(private readonly server: WebSocketServer) {
    server.on('connection', (socket, { url = '/' }) => {
      const seat: Seat = { room: new URL(url, this.url).searchParams.get('roomId') ?? '' }
      this.seats.set(socket, seat)
      socket.on('message', (data) => {
        const message = String(data)
        seat.signature = signatureOf(message) ?? seat.signature
        const pass = () => this.tellOthers(socket, seat.room, message)
        if (this.held) this.held.push(pass)
        else pass()
      })
      socket.on('close', () => {
        this.seats.delete(socket)
        const { room, signature: senderId } = seat
        if (senderId) this.tellOthers(socket, room, JSON.stringify({ type: 'leave', senderId }))
      })
    })
  }

  get url(): string {
    const address = this.server.address()
    if (!address || typeof address === 'string') throw new Error('The relay is not listening')
    return `ws://127.0.0.1:${address.port}`
  }

  pause(): void {
    this.held ??= []
  }

  resume(): void {
    const held = this.held ?? []
    this.held = null
    for (const pass of held) pass()
  }

  /** How many messages wait for `resume`. */
  queuedCount(): number {
    return this.held?.length ?? 0
  }

  async close(): Promise<void> {
    for (const socket of this.seats.keys()) socket.terminate()
    const closed = once(this.server, 'close')
    this.server.close()
    await closed
  }

  private tellOthers(from: WebSocket, room: string, message: string): void {
    for (const [socket, seat] of this.seats) {
      const listens = seat.room === room && socket.readyState === socket.OPEN
      if (listens && socket !== from) socket.send(message)
    }
  }
}

export type TestRelay = Relay

export async function startRelay(): Promise<TestRelay> {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  await once(server, 'listening')
  return new Relay(server)
}

export const shareLinkPath = (roomId = ROOM_ID): string => `/share/${roomId}`

/**
 * Opens the app as someone named `name` who meets others on the relay. A share link has no canvas
 * until the room's document has come, so the canvas is waited for only on `/`.
 */
export async function createPeer(
  browser: Browser,
  name: string,
  relayURL: string,
  { path = '/' }: { path?: string } = {}
) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  try {
    const page = await context.newPage()
    const canvas = new CanvasHelper(page)
    const query = new URLSearchParams({ collabTransport: 'test', collabRelay: relayURL })
    await page.goto(`${path}?test&${query}`)
    const bridge = await collabBridge(page)
    await bridge.evaluate((collab, localName) => collab.setLocalName(localName), name)
    if (path === '/') await canvas.waitForInit()
    // Only what goes wrong from here on is about the room.
    canvas.errors.length = 0
    return { context, page, canvas }
  } catch (error) {
    await context.close()
    throw error
  }
}

export type Peer = Awaited<ReturnType<typeof createPeer>>

/** What tests can ask of the page's rooms, once the app offers it. */
async function collabBridge(page: Page) {
  await page.waitForFunction(() => window.kalka?.test?.collab)
  return page.evaluateHandle(() => {
    const collab = window.kalka?.test?.collab
    if (!collab) throw new Error('The app does not offer its rooms to tests')
    return collab
  })
}

/** Joins a room in a new tab, as opening its link does. */
export async function connect({ page }: Peer, roomId = ROOM_ID): Promise<void> {
  const bridge = await collabBridge(page)
  const joined = await bridge.evaluate((collab, id) => collab.connect(id), roomId)
  if (!joined) throw new Error(`The app refused the room ${roomId}`)
}

/** Shares the open document in a room, as the Share button does. */
export async function share({ page }: Peer, roomId = ROOM_ID): Promise<void> {
  const bridge = await collabBridge(page)
  await bridge.evaluate((collab, id) => void collab.share(id), roomId)
}

/** How the room of the open tab is doing. */
export async function roomStatus({ page }: Peer) {
  const bridge = await collabBridge(page)
  return bridge.evaluate((collab) => collab.status())
}

/** The page's errors, without those about the local MCP server, which no test runs. */
export const collaborationErrors = ({ canvas }: Peer): string[] =>
  canvas.errors.filter((error) => !error.includes('127.0.0.1:7600'))
