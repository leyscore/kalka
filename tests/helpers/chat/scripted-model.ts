import type { ChatTransport, UIMessage } from 'ai'
import { simulateReadableStream } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'

import { MOCK_USAGE } from './usage'

type ModelAnswer = Awaited<ReturnType<MockLanguageModelV4['doStream']>>
/** One piece of what a model streams. */
export type ModelPart = ModelAnswer['stream'] extends ReadableStream<infer Part> ? Part : never

/** The model writes `delta`, as its answer or as its reasoning. */
export function says(delta: string, as: 'text' | 'reasoning' = 'text'): ModelPart[] {
  const id = `${as}-block`
  return [
    { type: `${as}-start`, id },
    { type: `${as}-delta`, id, delta },
    { type: `${as}-end`, id }
  ]
}

/** The model calls a tool. */
export function calls(toolCallId: string, toolName: string, input: object): ModelPart {
  return { type: 'tool-call', toolCallId, toolName, input: JSON.stringify(input) }
}

type ModelRequest = Parameters<MockLanguageModelV4['doStream']>[0]
/** What a model answers with: parts known in advance, or a stream it is still writing. */
type Answer = ModelPart[] | ReadableStream<ModelPart>

/** The part an answer ends on: waiting for its tools, or for good. */
export function finished(unified: 'stop' | 'tool-calls'): ModelPart {
  return { type: 'finish', finishReason: { unified, raw: undefined }, usage: MOCK_USAGE }
}

/**
 * A model that answers its nth request with what `answer(n)` gives, and says nothing once that
 * is undefined. Parts given in advance finish the way they imply.
 */
export function scriptedModel(
  answer: (nth: number, request: ModelRequest) => Answer | undefined | Promise<Answer | undefined>
): MockLanguageModelV4 {
  let requests = 0
  return new MockLanguageModelV4({
    async doStream(request) {
      const parts = (await answer(requests++, request)) ?? []
      if (parts instanceof ReadableStream) return { stream: parts }
      const callsTools = parts.some(({ type }) => type === 'tool-call')
      const chunks = [...parts, finished(callsTools ? 'tool-calls' : 'stop')]
      return {
        stream: simulateReadableStream({ chunks, initialDelayInMs: null, chunkDelayInMs: null })
      }
    }
  })
}

/** Sends a conversation, or one message saying `asked`, and gives the reply's stream. */
export function send(
  transport: ChatTransport<UIMessage>,
  asked: string | UIMessage[],
  { chatId = 'chat', signal }: { chatId?: string; signal?: AbortSignal } = {}
) {
  const messages: UIMessage[] =
    typeof asked === 'string'
      ? [{ id: 'request', role: 'user', parts: [{ type: 'text', text: asked }] }]
      : asked
  return transport.sendMessages({
    trigger: 'submit-message',
    messageId: undefined,
    chatId,
    messages,
    abortSignal: signal
  })
}

/** Reads a reply until it ends, or until `signal`, which stops listening as the chat does. */
export async function readToEnd(
  stream: ReadableStream<unknown>,
  signal?: AbortSignal
): Promise<void> {
  await stream.pipeTo(new WritableStream(), { signal })
}

/** What the app's tool loop asks to know of a model, for one that a test plays. */
export const playedModel = (model: MockLanguageModelV4) => ({
  model,
  effectiveModelID: 'played',
  providerID: 'openai' as const,
  thinkingLevel: () => 'default' as const,
  maxOutputTokens: 4096
})
