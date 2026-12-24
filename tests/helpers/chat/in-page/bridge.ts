import type { ChatTransport, UIMessage, UIMessageChunk } from 'ai'
import { simulateReadableStream } from 'ai'

type Transport = ChatTransport<UIMessage>

/** The document open in this page. */
export function openEditor() {
  const store = window.kalka?.getStore?.()
  if (!store) throw new Error('No document is open in this page')
  return store
}

/** Every message sent from now on goes to a transport `connect` makes. */
export function answerWith(connect: () => Transport): void {
  const setTransport = window.kalka?.setChatTransport
  if (!setTransport) throw new Error('The page does not let tests answer its chat')
  setTransport(connect)
}

let replies = 0

/** A transport that only answers: `reply` gives what follows the start of the message. */
export function answering(
  reply: (asked: string) => UIMessageChunk[] | Promise<UIMessageChunk[]>
): Transport {
  return {
    reconnectToStream: async () => null,
    async sendMessages({ messages }) {
      const request = messages.findLast(({ role }) => role === 'user')
      const said = request?.parts.find((part) => part.type === 'text')
      const chunks = await reply(said?.text ?? '')
      const start: UIMessageChunk = { type: 'start', messageId: `reply-${++replies}` }
      return simulateReadableStream({
        chunks: chunks[0]?.type === 'error' ? chunks : [start, ...chunks],
        initialDelayInMs: null,
        chunkDelayInMs: null
      })
    }
  }
}

/** A block of text or reasoning, whole. */
export function block(delta: string, as: 'text' | 'reasoning' = 'text', id: string = as) {
  return [
    { type: `${as}-start`, id },
    { type: `${as}-delta`, id, delta },
    { type: `${as}-end`, id }
  ] satisfies UIMessageChunk[]
}

export const DONE: UIMessageChunk = { type: 'finish', finishReason: 'stop' }
