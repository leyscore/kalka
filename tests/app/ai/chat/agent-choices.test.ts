import { afterEach, expect, test } from 'bun:test'

import { nextTick, shallowRef } from 'vue'

import { createAgentChoices, latestAgentChoices } from '@/app/ai/chat/agent-choices'
import { agentOffers, refuseAgentChoice } from '@/app/ai/chat/agent-offers'
import type { Conversation } from '@/app/ai/chat/history/types'

afterEach(() => {
  latestAgentChoices.value = {}
  agentOffers.value = {}
})

function conversation(agentChoices?: Conversation['agentChoices']): Conversation {
  return {
    id: 'chat',
    title: '',
    titleSource: 'fallback',
    backend: 'acp',
    profileId: null,
    documentId: 'document',
    documentName: 'Untitled',
    createdAt: '',
    updatedAt: '',
    interrupted: false,
    messages: [],
    ...(agentChoices && { agentChoices })
  }
}

function choicesIn(open: Conversation | null) {
  const current = shallowRef(open)
  const choices = createAgentChoices({
    current,
    setAgentChoices: async (agentChoices) => {
      if (current.value) current.value = { ...current.value, agentChoices }
    }
  })
  return { ...choices, current }
}

test('each conversation keeps its model, and a new one starts on the latest', () => {
  const { choiceOf, choose, current } = choicesIn(conversation({}))
  choose('claude-code', { model: 'opus' })
  choose('claude-code', { effort: 'max' })
  const first = current.value
  current.value = conversation({ ...latestAgentChoices.value })
  expect(choiceOf('claude-code')).toEqual({ model: 'opus', effort: 'max' })
  choose('claude-code', { model: 'haiku' })
  current.value = first
  expect(choiceOf('claude-code')).toEqual({ model: 'opus', effort: 'max' })
  expect(choiceOf('codex')).toEqual({})
})

test('a conversation from before agents had a choice follows the latest one', () => {
  latestAgentChoices.value = { codex: { model: 'large' } }
  expect(choicesIn(conversation()).choiceOf('codex')).toEqual({ model: 'large' })
  expect(choicesIn(null).choiceOf('codex')).toEqual({ model: 'large' })
})

test('a refused choice goes back to what the agent runs on', async () => {
  const { choiceOf, choose } = choicesIn(conversation({}))
  agentOffers.value = { codex: { model: { configId: 'model', current: 'small', options: [] } } }
  choose('codex', { model: 'large' })
  refuseAgentChoice('codex', 'model')
  await nextTick()
  expect(choiceOf('codex').model).toBe('small')
})
