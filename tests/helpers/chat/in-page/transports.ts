import type { UIMessageChunk } from 'ai'

import { answering, answerWith, block, DONE, openEditor } from './bridge'

/** An answer made only of Markdown: what the request mentions, and the answer to it. */
const MARKDOWN: readonly (readonly [mention: string, answer: () => string])[] = [
  [
    'unsafe markdown',
    () =>
      [
        '[unsafe](javascript:alert(1))',
        '![embedded](data:image/svg+xml,<svg onload=alert(1)></svg>)',
        `![approved](${window.location.origin}/assets/approved.png)`,
        '![unapproved](https://example.com/unapproved.png)',
        '![insecure](http://example.com/insecure.png)',
        '[safe](https://kalka.design)'
      ].join(' ')
  ],
  [
    'markdown table',
    () =>
      [
        '| Plan | Price |',
        '| --- | --- |',
        '| Free | `$0` |',
        '| Team | `$20` |',
        '',
        'More in [the guide](https://github.com/leyscore/kalka).'
      ].join('\n')
  ],
  ['code block', () => '```typescript\nconst greeting = "Hello"\n```']
]

/** A frame named Card, as `create_shape` makes one; nothing is added to the document. */
function drawnCard(): UIMessageChunk[] {
  const call = { toolCallId: `call-${crypto.randomUUID()}`, toolName: 'create_shape' }
  const card = { type: 'FRAME', name: 'Card' }
  const input = { ...card, x: 100, y: 100, width: 200, height: 150 }
  return [
    { type: 'tool-input-start', ...call },
    {
      type: 'tool-input-delta',
      toolCallId: call.toolCallId,
      inputTextDelta: JSON.stringify(input)
    },
    { type: 'tool-input-available', ...call, input },
    { type: 'tool-output-available', toolCallId: call.toolCallId, output: { id: '0:99', ...card } }
  ]
}

/**
 * Stands in for a provider: the words of a request choose what comes back, and any other
 * request is repeated in a "mock response". The request the model would read is kept on the
 * page's root element, as `data-last-chat-request`.
 */
export function standIn(): void {
  let dropped = false
  const transport = answering((asked) => {
    document.documentElement.dataset.lastChatRequest = asked
    const words = asked.toLowerCase()
    if (words.includes('expired key')) return [{ type: 'error', errorText: 'API key expired.' }]
    if (words.includes('missing agent')) throw new Error('Mock agent unavailable')
    if (words.includes('flaky request') && !dropped) {
      // Once only, and before any reply, as a connection drops.
      dropped = true
      throw new Error('Mock connection dropped')
    }

    const draws = /frame|rectangle/.test(words)
    const before = [
      ...(draws ? drawnCard() : []),
      ...(words.includes('reasoning')
        ? block('Inspecting the referenced layout.', 'reasoning')
        : [])
    ]
    if (words.includes('multiple parts')) {
      return [...before, ...block('First', 'text', 'a'), ...block('Second', 'text', 'b'), DONE]
    }
    const markdown = MARKDOWN.find(([mention]) => words.includes(mention))?.[1]
    const answer = draws
      ? 'Created a frame called "Card".'
      : (markdown?.() ?? `I'll help you with: "${asked}". Here's a mock response.`)
    return [...before, ...block(answer), DONE]
  })
  answerWith(() => transport)
}

/** Every reply thinks until `conclude`, then answers. */
export function thinkAloud() {
  let conclude: () => void = () => undefined
  answerWith(() => ({
    reconnectToStream: async () => null,
    async sendMessages() {
      const [opens, thought, closes] = block('Inspecting the selected layout.', 'reasoning')
      return new ReadableStream<UIMessageChunk>({
        start(reply) {
          for (const chunk of [{ type: 'start' } as const, opens, thought]) reply.enqueue(chunk)
          conclude = () => {
            const answer = block('Finished inspecting the layout.')
            for (const chunk of [closes, ...answer, DONE]) reply.enqueue(chunk)
            reply.close()
          }
        }
      })
    }
  }))
  return { conclude: () => conclude() }
}

/** A provider that refuses everything, and counts how often the chat connected to it. */
export function countConnections() {
  const seen = { connections: 0 }
  answerWith(() => {
    seen.connections++
    return answering(() => Promise.reject(new Error('Intentional test provider failure')))
  })
  return seen
}

/**
 * The main chat makes each version its request names by titling the version's frame, after
 * `wait`; with `fill` off it answers without writing any.
 */
export function writeVersions({ fill = true, wait = 0 }: { fill?: boolean; wait?: number }): void {
  const transport = answering(async (asked) => {
    await new Promise((resolve) => {
      setTimeout(resolve, wait)
    })
    const store = openEditor()
    // The frames of the other agents are listed after its own.
    const [mine = ''] = asked.split('Other agents are making')
    const frames = fill ? mine.matchAll(/^- "(?<version>[^"]+)" \(frame (?<frame>[^),\s]+)/gm) : []
    for (const { groups } of frames) {
      const text = `${groups?.version} heading`
      const title = { name: 'Heading', text, width: 400, height: 40 }
      store.graph.createNode('TEXT', groups?.frame ?? '', title)
    }
    store.requestRender()
    return [...block('Written.'), DONE]
  })
  answerWith(() => transport)
}
