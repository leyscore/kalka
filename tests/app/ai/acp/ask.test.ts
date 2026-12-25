import { afterEach, expect, test } from 'bun:test'

import type { ContentBlock } from '@agentclientprotocol/sdk'
import * as v from 'valibot'

import { ACP_AGENTS } from '@kalka/core/constants'

import { askAgent } from '@/app/ai/acp/ask'

import { fakeDesktop } from '#tests/helpers/tauri/desktop'
import { clearTauriMocks } from '#tests/helpers/tauri/mocks'

afterEach(clearTauriMocks)

const Asked = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    id: v.optional(v.number()),
    method: v.optional(v.string()),
    params: v.optional(v.record(v.string(), v.unknown()))
  })
)
const [agent] = ACP_AGENTS
const QUESTION: ContentBlock[] = [
  { type: 'text', text: 'What suits this spot?' },
  { type: 'image', mimeType: 'image/png', data: 'BwcH' }
]

/** A coding agent on this computer that answers in two pieces, or keeps silent. */
async function fakeAgent({ image = true, answers = true } = {}) {
  const asked: v.InferOutput<typeof Asked>[] = []
  const say = (message: object) =>
    desktop.send({
      event: 'Stdout',
      payload: [...new TextEncoder().encode(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)]
    })
  const speak = (text: string) => {
    const update = { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } }
    say({ method: 'session/update', params: { sessionId: 's1', update } })
  }
  const results: Record<string, object> = {
    initialize: { protocolVersion: 1, agentCapabilities: { promptCapabilities: { image } } },
    'session/new': { sessionId: 's1' },
    'session/prompt': { stopReason: 'end_turn' }
  }
  const desktop = await fakeDesktop({
    newer_agent_program: {},
    'plugin:shell|spawn': 7,
    'plugin:shell|kill': null,
    'plugin:shell|stdin_write': ({ buffer }: { buffer: number[] }) => {
      const message = v.parse(Asked, new TextDecoder().decode(Uint8Array.from(buffer)))
      asked.push(message)
      if (message.method === 'session/prompt') {
        if (!answers) return
        speak('A quiet ')
        speak('forest')
      }
      if (message.method) say({ id: message.id, result: results[message.method] })
    }
  })
  const paramsOf = (method: string) => asked.find((one) => one.method === method)?.params
  return { desktop, paramsOf }
}

const never = new AbortController().signal

test('an agent answers one question without servers of its own, then stops', async () => {
  const { desktop, paramsOf } = await fakeAgent()
  expect(await askAgent(agent, '/home/ada', QUESTION, never)).toBe('A quiet forest')
  expect(paramsOf('session/new')).toMatchObject({ cwd: '/home/ada', mcpServers: [] })
  expect(paramsOf('session/prompt')).toEqual({ sessionId: 's1', prompt: QUESTION })
  expect(desktop.commands().at(-1)).toBe('plugin:shell|kill')
})

test('an agent that reads no images gets the words alone', async () => {
  const { paramsOf } = await fakeAgent({ image: false })
  await askAgent(agent, '/home/ada', QUESTION, never)
  expect(paramsOf('session/prompt')).toMatchObject({ prompt: [QUESTION[0]] })
})

test('an agent nobody waits for any more is stopped', async () => {
  const { desktop, paramsOf } = await fakeAgent({ answers: false })
  const closed = new AbortController()
  const answer = askAgent(agent, '/home/ada', QUESTION, closed.signal)
  while (!paramsOf('session/prompt')) await Bun.sleep(1)
  closed.abort(new Error('Closed'))
  await expect(answer).rejects.toThrow('Closed')
  expect(desktop.commands().at(-1)).toBe('plugin:shell|kill')
})
