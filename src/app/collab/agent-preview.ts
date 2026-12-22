import * as v from 'valibot'

import { createCanvasPreview } from '@/app/ai/preview/canvas'
import type { CollabRoomConnection } from '@/app/collab/room/connection'
import type { EditorStore } from '@/app/editor/active-store'
import { onAgentPreview, type AgentPreviewEvent } from '@/app/presence/preview-stream'

/**
 * The most a peer's message may carry of a call's input, so none can flood the preview. A model
 * streams small pieces, and the preview itself also limits a whole call.
 */
export const MAX_PREVIEW_DELTA_LENGTH = 16_384

const idSchema = v.pipe(v.string(), v.nonEmpty(), v.maxLength(64))
const call = { agentId: idSchema, callId: idSchema }
const messageSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.variant('type', [
    v.object({ type: v.literal('start'), ...call, pageId: idSchema }),
    v.object({
      type: v.literal('delta'),
      ...call,
      text: v.pipe(v.string(), v.maxLength(MAX_PREVIEW_DELTA_LENGTH))
    }),
    v.object({ type: v.literal('finish'), ...call }),
    v.object({ type: v.literal('clear'), agentId: idSchema })
  ])
)

export function encodeAgentPreview(event: AgentPreviewEvent): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(event))
}

/**
 * An event as the messages peers accept: a long piece of input goes in several, in order. One
 * can end in the middle of a surrogate pair, which JSON escapes and the next message completes.
 */
export function encodeAgentPreviewMessages(event: AgentPreviewEvent): Uint8Array[] {
  if (event.type !== 'delta') return [encodeAgentPreview(event)]
  const messages: Uint8Array[] = []
  let rest = event.text
  do {
    messages.push(encodeAgentPreview({ ...event, text: rest.slice(0, MAX_PREVIEW_DELTA_LENGTH) }))
    rest = rest.slice(MAX_PREVIEW_DELTA_LENGTH)
  } while (rest !== '')
  return messages
}

/** Peers can send anything, so a message that does not fit the schema is ignored. */
export function decodeAgentPreview(data: Uint8Array): AgentPreviewEvent | null {
  const message = v.safeParse(messageSchema, new TextDecoder().decode(data))
  return message.success ? message.output : null
}

/** What draws a call as its input streams; our own agents' calls go through the same one. */
export interface RemotePreviewController {
  start(callId: string, signal?: AbortSignal): void
  delta(callId: string, text: string): void
  finish(callId: string): void
  clear(): void
}

/**
 * Sends what peers' agents build to one preview. A call is known by its peer, agent and own id,
 * so two people's agents never mix, and leaving ends what a peer had started.
 */
export function createRemotePreviewRouter(
  controller: RemotePreviewController,
  /** Told the page of each call, just before the call starts. */
  setPage: (pageId: string) => void
) {
  /** Open calls, under the prefix that all calls of one agent share. */
  const open = new Set<string>()
  const prefixOf = (...ids: string[]) => ids.map((id) => `${id}\u0000`).join('')

  function finish(call: string) {
    if (open.delete(call)) controller.finish(call)
  }

  function finishAll(prefix: string) {
    for (const call of open) if (call.startsWith(prefix)) finish(call)
  }

  return {
    receive(event: AgentPreviewEvent, peerId: string): void {
      const agent = prefixOf(peerId, event.agentId)
      if (event.type === 'clear') {
        finishAll(agent)
        return
      }
      const key = agent + event.callId
      switch (event.type) {
        case 'start':
          finish(key)
          open.add(key)
          setPage(event.pageId)
          controller.start(key)
          break
        case 'delta':
          // Someone who joined in the middle of a call never saw it start, and waits for the next.
          if (open.has(key)) controller.delta(key, event.text)
          break
        case 'finish':
          finish(key)
          break
      }
    },
    peerLeft(peerId: string): void {
      finishAll(prefixOf(peerId))
    },
    clear(): void {
      open.clear()
      controller.clear()
    }
  }
}

/**
 * Shows here what other people's agents build as it streams, and sends them ours. A preview is
 * drawn only where its page exists, and while this document is the one on screen.
 */
export function shareAgentPreviews(
  store: EditorStore,
  {
    agentPreview: [send, receive],
    onPeerLeave
  }: Pick<CollabRoomConnection, 'agentPreview' | 'onPeerLeave'>,
  /** What draws the previews, given how to read the page they are for. */
  createController: (pageId: () => string) => RemotePreviewController = (pageId) =>
    createCanvasPreview(store, pageId, { activeTabOnly: false })
): () => void {
  let pageId = store.state.currentPageId
  let stopped = false
  const previews = createRemotePreviewRouter(
    createController(() => pageId),
    (next) => {
      pageId = next
    }
  )

  receive((data, peerId) => {
    const event = stopped ? null : decodeAgentPreview(data)
    if (event) previews.receive(event, peerId)
  })
  const stopSending = onAgentPreview(store, (event) => {
    for (const message of encodeAgentPreviewMessages(event)) send(message)
  })
  const stopLeaving = onPeerLeave((peerId) => previews.peerLeft(peerId))

  return () => {
    stopped = true
    stopSending()
    stopLeaving()
    previews.clear()
  }
}
