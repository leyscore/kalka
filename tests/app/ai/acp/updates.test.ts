import { describe, expect, test } from 'bun:test'

import type { SessionUpdate, ToolCall, ToolCallUpdate } from '@agentclientprotocol/sdk'

import { createUpdateMapper } from '@/app/ai/acp/map-update'

const says = (text: string): SessionUpdate => ({
  sessionUpdate: 'agent_message_chunk',
  content: { type: 'text', text }
})
const thinks = (text: string): SessionUpdate => ({
  sessionUpdate: 'agent_thought_chunk',
  content: { type: 'text', text }
})
const calls = (call: Partial<ToolCall> = {}): SessionUpdate => ({
  sessionUpdate: 'tool_call',
  toolCallId: 'call',
  title: 'draw',
  ...call
})
const reports = (update: Partial<ToolCallUpdate>): SessionUpdate => ({
  sessionUpdate: 'tool_call_update',
  toolCallId: 'call',
  ...update
})

/** What the chat gets for a whole reply. */
function chatOf(...updates: SessionUpdate[]) {
  const mapper = createUpdateMapper('m')
  return [...updates.flatMap((update) => mapper.map(update)), ...mapper.close()]
}

const tool = { toolCallId: 'call', providerExecuted: true }
const named = { ...tool, toolName: 'draw', title: 'draw' }

describe('a reply of an agent, in the chat', () => {
  test('is one part per run of text, however it was cut up', () => {
    expect(chatOf(says('Hel'), says(''), says('lo'))).toEqual([
      { type: 'text-start', id: 'text-m-1' },
      { type: 'text-delta', id: 'text-m-1', delta: 'Hel' },
      { type: 'text-delta', id: 'text-m-1', delta: 'lo' },
      { type: 'text-end', id: 'text-m-1' }
    ])
  })

  test('keeps text, thoughts and tools in the order they came', () => {
    const inOrder = chatOf(says('First'), thinks('Hm'), thinks('m'), calls(), says('Then'))
    expect(inOrder).toEqual([
      { type: 'text-start', id: 'text-m-1' },
      { type: 'text-delta', id: 'text-m-1', delta: 'First' },
      { type: 'text-end', id: 'text-m-1' },
      { type: 'reasoning-start', id: 'reasoning-m-2' },
      { type: 'reasoning-delta', id: 'reasoning-m-2', delta: 'Hm' },
      { type: 'reasoning-delta', id: 'reasoning-m-2', delta: 'm' },
      { type: 'reasoning-end', id: 'reasoning-m-2' },
      { type: 'tool-input-start', ...named },
      { type: 'text-start', id: 'text-m-3' },
      { type: 'text-delta', id: 'text-m-3', delta: 'Then' },
      { type: 'text-end', id: 'text-m-3' }
    ])
  })

  test('is not cut by a tool that is still working', () => {
    const steps = chatOf(says('a'), reports({ status: 'in_progress' }), says('b'))
    expect(steps.map(({ type }) => type)).toEqual([
      'text-start',
      'text-delta',
      'text-delta',
      'text-end'
    ])
  })

  test('has nothing for silence, pictures and what the chat does not show', () => {
    const picture = { type: 'image', mimeType: 'image/png', data: '' } as const
    expect(
      chatOf(
        says(''),
        thinks(''),
        { sessionUpdate: 'agent_message_chunk', content: picture },
        { sessionUpdate: 'agent_thought_chunk', content: picture },
        { sessionUpdate: 'available_commands_update', availableCommands: [] }
      )
    ).toEqual([])
  })
})

describe('a tool an agent calls', () => {
  test('shows what it was given', () => {
    const rawInput = { id: '1:2', color: '#f00' }
    expect(chatOf(calls({ rawInput }))).toEqual([
      { type: 'tool-input-start', ...named },
      { type: 'tool-input-available', ...named, input: rawInput }
    ])
  })

  test('is unknown without a title', () => {
    expect(chatOf(calls({ title: '' }))).toMatchObject([{ toolName: 'unknown' }])
  })

  const text = (text: string) => ({ type: 'content', content: { type: 'text', text } }) as const

  test.each([
    ['what it made', { rawOutput: { id: '1:5' } }, { id: '1:5' }],
    ['what it said', { content: [text('Done'), text('Twice')] }, 'Done\nTwice']
  ])('ends with %s', (_what, result, output) => {
    expect(chatOf(reports({ status: 'completed', ...result }))).toEqual([
      { type: 'tool-output-available', ...tool, output }
    ])
  })

  test.each([
    ['its own words', { content: [text('Layer not found')] }, 'Layer not found'],
    ['its raw error', { rawOutput: { error: { message: 'No such layer' } } }, 'No such layer'],
    ['nothing at all', {}, 'Tool call failed']
  ])('fails with %s', (_what, result, errorText) => {
    expect(chatOf(reports({ status: 'failed', ...result }))).toEqual([
      { type: 'tool-output-error', ...tool, errorText }
    ])
  })

  test('may be over as soon as it is announced', () => {
    const rawOutput = { result: 'ok' }
    expect(chatOf(calls({ status: 'completed', rawInput: {}, rawOutput }))).toEqual([
      { type: 'tool-input-start', ...named },
      { type: 'tool-input-available', ...named, input: {} },
      { type: 'tool-output-available', ...tool, output: rawOutput }
    ])
  })
})
