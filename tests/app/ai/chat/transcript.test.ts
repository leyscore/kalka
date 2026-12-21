import { describe, expect, test } from 'bun:test'

import type { UIMessage } from 'ai'

import { isAwaitingAgent, messageText, turnOffers } from '@/app/ai/chat/transcript'

const ask: UIMessage = { id: 'ask', role: 'user', parts: [{ type: 'text', text: 'Add a card' }] }
const reply = (...parts: UIMessage['parts']): UIMessage => ({
  id: 'reply',
  role: 'assistant',
  parts
})
const call = (state: string) =>
  ({ type: 'tool-render', toolCallId: 'a', state, input: {} }) as UIMessage['parts'][number]

test('messageText joins the text and leaves out the rest', () => {
  const message = reply({ type: 'text', text: 'One' }, call('output-available'), {
    type: 'text',
    text: 'Two'
  })
  expect(messageText(message)).toBe('OneTwo')
})

describe('isAwaitingAgent', () => {
  test('waits until the reply has something to show', () => {
    expect(isAwaitingAgent([ask], 'submitted')).toBe(true)
    expect(isAwaitingAgent([ask, reply()], 'streaming')).toBe(true)
    expect(isAwaitingAgent([ask, reply({ type: 'step-start' })], 'streaming')).toBe(true)
    expect(isAwaitingAgent([ask, reply({ type: 'text', text: 'Hi' })], 'streaming')).toBe(false)
  })

  test('waits again once a call has answered, not while it runs', () => {
    expect(isAwaitingAgent([ask, reply(call('input-available'))], 'streaming')).toBe(false)
    expect(isAwaitingAgent([ask, reply(call('output-available'))], 'streaming')).toBe(true)
    expect(isAwaitingAgent([ask, reply(call('output-error'))], 'streaming')).toBe(true)
  })

  test('never waits in an idle chat', () => {
    expect(isAwaitingAgent([ask], 'ready')).toBe(false)
    expect(isAwaitingAgent([ask], 'error')).toBe(false)
  })
})

describe('turnOffers', () => {
  test('offers to rewrite the last reply and reword the last request', () => {
    const offers = turnOffers([ask, reply({ type: 'text', text: 'Hi' })], true)
    expect(offers).toEqual({ regenerate: 'reply', retry: undefined, edit: 'ask' })
  })

  test('a request nothing answered is retried, not the reply before it', () => {
    const again = { ...ask, id: 'again' }
    const offers = turnOffers([ask, reply({ type: 'text', text: 'Hi' }), again], true)
    expect(offers).toEqual({ regenerate: undefined, retry: 'again', edit: 'again' })
  })

  test('offers nothing while the agent works or in an empty chat', () => {
    expect(turnOffers([ask], false)).toEqual({})
    expect(turnOffers([], true)).toEqual({})
  })
})
