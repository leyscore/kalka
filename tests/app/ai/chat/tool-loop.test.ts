import 'fake-indexeddb/auto'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { createToolLoopTransport, offeredInToolset } from '@/app/ai/chat/tool-loop'
import type { ThinkingLevel } from '@/app/ai/models/types'
import type { EditorStore } from '@/app/editor/active-store'
import { createEditorStore } from '@/app/editor/session/create'

import { readToEnd, says, scriptedModel, send } from '#tests/helpers/chat/scripted-model'

describe('the thinking level a provider receives', () => {
  let store: EditorStore
  beforeAll(() => {
    store = createEditorStore()
  })
  afterAll(() => store.dispose())

  /** Asks one question at each level in turn, and gives what the provider was sent for it. */
  async function askAt(providerID: 'anthropic' | 'openrouter', levels: ThinkingLevel[]) {
    const model = scriptedModel(() => says('Done'))
    let level: ThinkingLevel = 'default'
    const transport = createToolLoopTransport({
      store,
      model,
      providerID,
      effectiveModelID: 'test-model',
      maxOutputTokens: 100,
      thinkingLevel: () => level
    })
    for (level of levels) await readToEnd(await send(transport, 'Hello'))
    return model.doStreamCalls.map(({ reasoning, providerOptions }) => ({
      reasoning,
      providerOptions
    }))
  }

  test('is the one chosen when the message leaves, next to prompt caching', async () => {
    const requests = await askAt('anthropic', ['high', 'off', 'default'])
    expect(requests.map(({ reasoning }) => reasoning)).toEqual(['high', 'none', undefined])
    const [{ providerOptions }] = requests
    expect(providerOptions).toEqual({ anthropic: { cacheControl: { type: 'ephemeral' } } })
  })

  test('is its own option on OpenRouter', async () => {
    const [{ providerOptions }] = await askAt('openrouter', ['minimal'])
    expect(providerOptions).toMatchObject({ openrouter: { reasoning: { effort: 'minimal' } } })
  })
})

describe('the tools an agent is offered', () => {
  test.each([
    ['render', { inSettings: true, offered: true }],
    ['add_review_note', { inSettings: false, offered: false }]
  ])('are those of Settings when it can do anything: %s', (tool, { inSettings, offered }) => {
    expect(offeredInToolset(tool, inSettings, undefined)).toBe(offered)
  })

  const reviewer = { readOnly: true, also: ['add_review_note'], never: ['get_comments'] }
  test.each([
    ['reads the document', 'get_screenshot', { inSettings: true, offered: true }],
    ['changes the document', 'render', { inSettings: true, offered: false }],
    [
      'is part of its job though off in Settings',
      'add_review_note',
      { inSettings: false, offered: true }
    ],
    ['is kept from it', 'get_comments', { inSettings: true, offered: false }],
    ['is off in Settings', 'get_node', { inSettings: false, offered: false }]
  ])('follow a narrow job: a tool that %s', (_, tool, { inSettings, offered }) => {
    expect(offeredInToolset(tool, inSettings, reviewer)).toBe(offered)
  })
})
