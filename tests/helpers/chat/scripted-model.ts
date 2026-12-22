import { convertArrayToReadableStream, MockLanguageModelV4 } from 'ai/test'

import { createToolLoopTransport } from '@/app/ai/chat/tool-loop'

import { MOCK_USAGE, type ModelPart } from './usage'

type Prompt = Parameters<MockLanguageModelV4['doStream']>[0]['prompt']

const START: ModelPart = { type: 'stream-start', warnings: [] }
const CARD = '<Frame name="Card" w={120} h={80} />'

/** The words of the latest request, which can come in several parts. */
function lastRequest(prompt: Prompt): string {
  const request = prompt.findLast((message) => message.role === 'user')
  const parts = request?.content ?? []
  return parts.map((part) => (part.type === 'text' ? part.text : '')).join('')
}

/** Draws a card when asked something, and says "Done" once it has the card. */
function nextStep(prompt: Prompt, id: string): ModelPart[] {
  const finish = (unified: 'stop' | 'tool-calls'): ModelPart => ({
    type: 'finish',
    finishReason: { unified, raw: undefined },
    usage: MOCK_USAGE
  })
  if (prompt.at(-1)?.role === 'tool') {
    const text: ModelPart[] = [
      { type: 'text-start', id },
      { type: 'text-delta', id, delta: 'Done' },
      { type: 'text-end', id }
    ]
    return [...text, finish('stop')]
  }
  document.documentElement.dataset.lastModelRequest = lastRequest(prompt)
  const input = JSON.stringify({ jsx: CARD })
  return [{ type: 'tool-call', toolCallId: id, toolName: 'render', input }, finish('tool-calls')]
}

/** Runs the app's own tool loop on a scripted model. This runs in the browser. */
export function runToolLoopOnScript(): void {
  const store = window.kalka?.getStore?.()
  const setTransport = window.kalka?.setChatTransport
  if (!store || !setTransport) throw new Error('The chat does not take another model here')

  const model = new MockLanguageModelV4({
    modelId: 'scripted',
    doStream: async ({ prompt }) => {
      const parts = nextStep(prompt, `call-${model.doStreamCalls.length}`)
      return { stream: convertArrayToReadableStream([START, ...parts]) }
    }
  })
  setTransport(() =>
    createToolLoopTransport({
      store,
      model,
      providerID: 'openai',
      effectiveModelID: model.modelId,
      maxOutputTokens: 1000,
      thinkingLevel: () => 'default'
    })
  )
}
