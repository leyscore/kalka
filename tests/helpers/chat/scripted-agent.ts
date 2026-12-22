import type { UIMessage, UIMessageChunk } from 'ai'

/** Agents that answer from a script instead of a model. This runs in the browser. */

type Reply = ReadableStream<UIMessageChunk>
type Chunks = UIMessageChunk[]

/** Has `answer` reply to every message of the chat. */
function answerWith(answer: (request: string, id: string) => Reply): void {
  const setTransport = window.kalka?.setChatTransport
  if (!setTransport) throw new Error('The chat does not take another agent here')
  let replies = 0
  setTransport(() => ({
    reconnectToStream: async () => null,
    sendMessages: async ({ messages }) => {
      replies += 1
      return answer(lastRequest(messages), `mock-msg-${replies}`)
    }
  }))
}

function lastRequest(messages: UIMessage[]): string {
  const parts = messages.findLast(({ role }) => role === 'user')?.parts ?? []
  return parts.find((part) => part.type === 'text')?.text ?? ''
}

const streamOf = (chunks: Chunks): Reply =>
  new ReadableStream({
    start(reply) {
      for (const chunk of chunks) reply.enqueue(chunk)
      reply.close()
    }
  })

const says = (delta: string, id = 'text-1'): Chunks => [
  { type: 'text-start', id },
  { type: 'text-delta', id, delta },
  { type: 'text-end', id }
]

const thinks = (delta: string, id = 'reasoning-1'): Chunks => [
  { type: 'reasoning-start', id },
  { type: 'reasoning-delta', id, delta },
  { type: 'reasoning-end', id }
]

function drawsCard(toolCallId: string): Chunks {
  const call = { toolCallId, toolName: 'create_shape' }
  const card = { type: 'FRAME', name: 'Card' }
  const input = { ...card, x: 100, y: 100, width: 200, height: 150 }
  return [
    { type: 'tool-input-start', ...call },
    { type: 'tool-input-delta', toolCallId, inputTextDelta: JSON.stringify(input) },
    { type: 'tool-input-available', ...call, input },
    { type: 'tool-output-available', toolCallId, output: { id: '0:99', ...card } }
  ]
}

const FINISH: UIMessageChunk = { type: 'finish', finishReason: 'stop' }

const CODE = '```typescript\nconst greeting = "Hello"\n```'

const TABLE = `The button now has these states:

| State | Look |
| --- | --- |
| Default | Burnt orange \`#c2410c\` with the soft glow |
| Hover | Brighter \`#ea580c\` with a bigger glow |
| Disabled | Muted \`#374151\` with grey text |

- [x] Variants created
- [ ] Checked in preview

See [the guide](https://github.com/leyscore/kalka/blob/main/packages/docs/guide.md).`

/** Links and pictures of which the chat must show only the last link and the app's own picture. */
const unsafeMarkdown = () =>
  [
    '[unsafe](javascript:alert(1))',
    '![embedded](data:image/svg+xml,<svg onload=alert(1)></svg>)',
    `![approved](${location.origin}/assets/approved.png)`,
    '![unapproved](https://example.com/unapproved.png)',
    '![insecure](http://example.com/insecure.png)',
    '[safe](https://kalka.design)'
  ].join(' ')

/**
 * An agent that does what the words of a request ask for: "frame" or "rectangle" has it draw,
 * "reasoning" think, "code block", "markdown table" or "unsafe markdown" write that, and
 * "expired key", "missing agent" or "flaky request" fail. It repeats any other request.
 */
export function answerFromKeywords(): void {
  let hasDropped = false

  answerWith((request, messageId) => {
    document.documentElement.dataset.lastChatRequest = request
    const text = request.toLowerCase()
    const asksFor = (...words: string[]) => words.some((word) => text.includes(word))

    if (asksFor('expired key')) return streamOf([{ type: 'error', errorText: 'API key expired.' }])
    if (asksFor('missing agent')) throw new Error('Mock agent unavailable')
    // Only the first time, before any reply, as when the connection drops.
    if (asksFor('flaky request') && !hasDropped) {
      hasDropped = true
      throw new Error('Mock connection dropped')
    }

    const draws = asksFor('frame', 'rectangle')
    const answer = () => {
      if (asksFor('multiple parts'))
        return [...says('First', 'text-a'), ...says('Second', 'text-b')]
      if (draws) return says('Created a frame called "Card".')
      if (asksFor('unsafe markdown')) return says(unsafeMarkdown())
      if (asksFor('markdown table')) return says(TABLE)
      if (asksFor('code block')) return says(CODE)
      return says(`I'll help you with: "${request}". Here's a mock response.`)
    }
    return streamOf([
      { type: 'start', messageId },
      ...(draws ? drawsCard(`call-${messageId}`) : []),
      ...(asksFor('reasoning') ? thinks('Inspecting the referenced layout.') : []),
      ...answer(),
      FINISH
    ])
  })
}

/** An agent that thinks until the window gets `event`, and only then answers. */
export function thinkUntil(event: string): void {
  answerWith((_, messageId) => {
    const thought = thinks('Inspecting the selected layout.', 'thinking')
    const ending = thought.splice(-1)
    return new ReadableStream({
      start(reply) {
        const send = (chunks: Chunks) => chunks.forEach((chunk) => reply.enqueue(chunk))
        const finish = () => {
          send([...ending, ...says('Finished inspecting the layout.', 'answer'), FINISH])
          reply.close()
        }
        send([{ type: 'start', messageId }, ...thought])
        window.addEventListener(event, finish, { once: true })
      }
    })
  })
}
