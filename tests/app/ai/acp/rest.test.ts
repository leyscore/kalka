import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test'

import type { AgentCapabilities } from '@agentclientprotocol/sdk'
import type { UIMessage } from 'ai'

import { ACP_AGENTS } from '@kalka/core/constants'

import { ACPChatTransport, type ACPReplyUsage } from '@/app/ai/acp/transport'
import { access } from '@/app/automation/mcp/access'

import { fakeDesktop } from '#tests/helpers/tauri/desktop'
import { clearTauriMocks } from '#tests/helpers/tauri/mocks'

const A_LONG_WHILE = 60 * 60_000
/** Gemini CLI, the agent that starts without asking the desktop app for a newer program. */
const [, , gemini] = ACP_AGENTS

interface Asked {
  id?: number
  method: string
  params: { sessionId?: string; prompt?: { text: string }[] }
}

interface Temper {
  /** The requests it refuses, with what it says. */
  refuses?: Partial<Record<string, string>>
  /** Whether its replies never end. */
  endless?: boolean
}

/**
 * An agent on a computer that remembers its sessions, as the real ones do, and what it was asked,
 * one list for each time it was started.
 */
async function installedAgent(
  agentCapabilities: AgentCapabilities,
  { refuses = {}, endless = false }: Temper = {}
) {
  const runs: Asked[][] = []
  let cost = 0

  function answer({ method, params }: Asked): unknown {
    if (method === 'initialize') return { protocolVersion: 1, agentCapabilities }
    if (method === 'session/new') return { sessionId: `session-${runs.length}` }
    if (method !== 'session/prompt') return {}
    cost += 1
    update(params.sessionId, {
      sessionUpdate: 'usage_update',
      used: 1,
      size: 2,
      cost: { amount: cost, currency: 'USD' }
    })
    return { stopReason: 'end_turn' }
  }

  const say = (message: object) =>
    desktop.send({
      event: 'Stdout',
      payload: [...new TextEncoder().encode(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)]
    })
  const update = (sessionId: string | undefined, change: object) =>
    say({ method: 'session/update', params: { sessionId, update: change } })

  const desktop = await fakeDesktop({
    'plugin:shell|spawn': () => runs.push([]),
    'plugin:shell|stdin_write': ({ buffer }: { buffer: number[] }) => {
      const asked: Asked = JSON.parse(new TextDecoder().decode(Uint8Array.from(buffer)))
      runs.at(-1)?.push(asked)
      if (asked.id === undefined) return
      if (asked.method === 'session/load') {
        update(asked.params.sessionId, {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'Said before' }
        })
      }
      if (endless && asked.method === 'session/prompt') return
      const refusal = refuses[asked.method]
      if (refusal) say({ id: asked.id, error: { code: -32002, message: refusal } })
      else say({ id: asked.id, result: answer(asked) })
    },
    'plugin:shell|kill': () => desktop.send({ event: 'Terminated', payload: { code: null } })
  })
  const stops = () => desktop.commands().filter((name) => name === 'plugin:shell|kill').length
  return { runs, stops, methods: () => runs.map((run) => run.map(({ method }) => method)) }
}

const says = (id: string, role: UIMessage['role']): UIMessage => ({
  id,
  role,
  parts: [{ type: 'text', text: id }]
})

/** A conversation with the agent, which grows with each message sent. */
function converse() {
  const costs: ACPReplyUsage['cost'][] = []
  const transport = new ACPChatTransport({
    agentDef: gemini,
    onUsage: ({ cost }) => costs.push(cost)
  })
  const messages: UIMessage[] = []

  /** Sends `text`, and gives the words of the reply once it is over. */
  async function send(text: string): Promise<string> {
    messages.push(says(text, 'user'))
    const reply = await transport.sendMessages({
      trigger: 'submit-message',
      chatId: 'chat',
      messageId: undefined,
      messages,
      abortSignal: undefined
    })
    let words = ''
    for await (const chunk of reply) if (chunk.type === 'text-delta') words += chunk.delta
    messages.push(says(`Done: ${text}`, 'assistant'))
    return words
  }
  return { transport, send, costs }
}

const said = (run: Asked[] | undefined) =>
  run?.find(({ method }) => method === 'session/prompt')?.params

let token: string | null
beforeEach(() => {
  token = access.token
  access.token = 'token'
  jest.useFakeTimers()
})
afterEach(async () => {
  jest.useRealTimers()
  access.token = token
  await clearTauriMocks()
})

describe('an agent with nothing to do', () => {
  test('stops, and goes on with its own session at the next message', async () => {
    const agent = await installedAgent({ sessionCapabilities: { resume: {} }, loadSession: true })
    const { send, costs } = converse()
    await send('First')
    expect(agent.stops()).toBe(0)
    jest.advanceTimersByTime(A_LONG_WHILE)
    expect(agent.stops()).toBe(1)

    await send('Second')
    expect(agent.methods()[1]).toEqual(['initialize', 'session/resume', 'session/prompt'])
    // It remembers the talk, so it hears the message alone, and only what is new is counted.
    expect(said(agent.runs[1])).toMatchObject({
      sessionId: 'session-1',
      prompt: [{ text: 'Second' }]
    })
    expect(costs).toEqual([1, 1])
  })

  test('that can only load its session does not say the conversation again', async () => {
    const agent = await installedAgent({ loadSession: true })
    const { send } = converse()
    await send('First')
    jest.advanceTimersByTime(A_LONG_WHILE)
    expect(await send('Second')).toBe('')
    expect(agent.methods()[1]).toEqual(['initialize', 'session/load', 'session/prompt'])
    expect(said(agent.runs[1])?.prompt).toEqual([expect.objectContaining({ text: 'Second' })])
  })

  test.each([
    ['lost its session', { sessionCapabilities: { resume: {} } }],
    ['cannot go back to one', {}]
  ])('that %s is told the conversation in a new one', async (_, capabilities) => {
    const agent = await installedAgent(capabilities, {
      refuses: { 'session/resume': 'Session not found' }
    })
    const { send } = converse()
    await send('First')
    jest.advanceTimersByTime(A_LONG_WHILE)
    await send('Second')
    expect(said(agent.runs[1])?.sessionId).toBe('session-2')
    expect(said(agent.runs[1])?.prompt?.[0].text).toContain('Done: First')
  })

  test('starts again as the person writes, once', async () => {
    const agent = await installedAgent({ sessionCapabilities: { resume: {} } })
    const { send, transport } = converse()
    transport.wake()
    expect(agent.runs).toHaveLength(0)
    await send('First')
    jest.advanceTimersByTime(A_LONG_WHILE)
    transport.wake()
    transport.wake()
    await send('Second')
    expect(agent.runs).toHaveLength(2)
  })

  test('that was asked nothing yet stops too, and starts on a new session', async () => {
    const agent = await installedAgent({ sessionCapabilities: { resume: {} } })
    const { send, transport } = converse()
    transport.warm()
    await Reflect.get(transport, 'starting')
    jest.advanceTimersByTime(A_LONG_WHILE)
    expect(agent.stops()).toBe(1)
    await send('First')
    expect(said(agent.runs[1])?.sessionId).toBe('session-2')
  })

  test('keeps running while it replies, however long that takes', async () => {
    const agent = await installedAgent({ sessionCapabilities: { resume: {} } }, { endless: true })
    const stop = new AbortController()
    const { transport } = converse()
    await transport.sendMessages({
      trigger: 'submit-message',
      chatId: 'chat',
      messageId: undefined,
      messages: [says('First', 'user')],
      abortSignal: stop.signal
    })
    jest.advanceTimersByTime(A_LONG_WHILE)
    expect(agent.stops()).toBe(0)

    stop.abort()
    jest.advanceTimersByTime(A_LONG_WHILE)
    expect(agent.stops()).toBe(1)
  })
})
