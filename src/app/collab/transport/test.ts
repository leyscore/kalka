import * as v from 'valibot'

import { appRuntimeConfig } from '@/app/runtime/config'
import { COLLAB_APP_ID } from '@/constants'

import { MAX_ACTION_NAME_BYTES, type CollabActionReceiver, type CollabRoomTransport } from './types'

const MAX_MESSAGE_LENGTH = 8 * 1024 * 1024
/** Peers greet each other through the relay as soon as they connect. */
const DISCOVERY_MS = 1000

const addressing = { senderId: v.string(), targetId: v.optional(v.string()) }
const isByte = (value: unknown) =>
  Number.isInteger(value) && Number(value) >= 0 && Number(value) < 256
// One check for the whole list: a document's first sync is millions of numbers.
const bytesSchema = v.custom<number[]>((value) => Array.isArray(value) && value.every(isByte))
const messageSchema = v.pipe(
  v.string(),
  v.maxLength(MAX_MESSAGE_LENGTH),
  v.parseJson(),
  v.variant('type', [
    v.object({ type: v.picklist(['hello', 'welcome', 'leave']), ...addressing }),
    v.object({
      type: v.literal('action'),
      ...addressing,
      namespace: v.string(),
      data: bytesSchema
    })
  ])
)
type RelayMessage = v.InferOutput<typeof messageSchema>
/** A message before it says who sends it. */
type Outgoing =
  | { type: 'hello' | 'welcome' | 'leave'; targetId?: string }
  | { type: 'action'; targetId?: string; namespace: string; data: number[] }

/**
 * Rooms for the browser tests: every page connects to one WebSocket relay (`collabRelay` in the
 * address), which passes each message to the others.
 */
export function joinTestCollabRoom(roomId: string): CollabRoomTransport {
  const relay = appRuntimeConfig.collaborationRelayURL
  if (!relay) throw new Error('Test collaboration transport requires collabRelay')
  const url = new URL(relay)
  // Under the app's id, as Trystero's rooms: builds with another document format never meet.
  url.searchParams.set('roomId', `${COLLAB_APP_ID}:${roomId}`)

  const ownId = crypto.randomUUID()
  const socket = new WebSocket(url)
  const present = new Set<string>()
  const receivers = new Map<string, CollabActionReceiver>()
  let greet: (peerId: string) => void = () => undefined
  let farewell: (peerId: string) => void = () => undefined
  let left = false

  const connected = new Promise<boolean>((resolve) => {
    socket.addEventListener('open', () => resolve(true), { once: true })
    socket.addEventListener('close', () => resolve(false), { once: true })
  })

  function post(message: Outgoing) {
    const text = JSON.stringify({ ...message, senderId: ownId } satisfies RelayMessage)
    if (socket.readyState === WebSocket.OPEN) socket.send(text)
    // What is sent while connecting goes out in order once connected; after leaving, nothing does.
    else if (socket.readyState === WebSocket.CONNECTING) {
      void connected.then((open) => open && socket.send(text))
    }
  }

  function meet(peerId: string) {
    if (present.has(peerId)) return
    present.add(peerId)
    greet(peerId)
  }

  function receive(message: RelayMessage) {
    const { senderId } = message
    if (message.type === 'leave') {
      if (present.delete(senderId)) farewell(senderId)
      return
    }
    meet(senderId)
    if (message.type === 'hello') post({ type: 'welcome', targetId: senderId })
    else if (message.type === 'action') {
      receivers.get(message.namespace)?.(Uint8Array.from(message.data), senderId)
    }
  }

  socket.addEventListener('error', () => {
    console.error('Test collaboration relay connection failed', socket.url)
  })
  socket.addEventListener('message', (event: MessageEvent<unknown>) => {
    const message = v.safeParse(messageSchema, event.data)
    if (!message.success || message.output.senderId === ownId) return
    const { targetId } = message.output
    if (!targetId || targetId === ownId) receive(message.output)
  })
  post({ type: 'hello' })

  return {
    makeAction(namespace) {
      // Trystero refuses these too, so a name that is too long fails here first.
      if (new TextEncoder().encode(namespace).length > MAX_ACTION_NAME_BYTES) {
        throw new Error(`Action name "${namespace}" exceeds ${MAX_ACTION_NAME_BYTES} bytes`)
      }
      return [
        (data, targetId) => post({ type: 'action', targetId, namespace, data: [...data] }),
        (handler) => {
          if (receivers.has(namespace)) {
            throw new Error(`Collaboration action ${namespace} is already registered`)
          }
          receivers.set(namespace, handler)
        }
      ]
    },
    onPeerJoin(handler) {
      greet = handler
      for (const peerId of present) queueMicrotask(() => handler(peerId))
    },
    onPeerLeave(handler) {
      farewell = handler
    },
    signalingConnected: () => socket.readyState === WebSocket.OPEN,
    discoveryMs: DISCOVERY_MS,
    async leave() {
      if (left) return
      left = true
      present.clear()
      receivers.clear()
      if (socket.readyState === WebSocket.CONNECTING) await connected
      if (socket.readyState === WebSocket.OPEN) post({ type: 'leave' })
      socket.close()
    }
  }
}
