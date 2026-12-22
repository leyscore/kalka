import { expect, test } from 'bun:test'

import { computed, ref } from 'vue'

import type { ReferenceLibrary, ReferenceLibraryState } from '@/app/integrations/mcp/libraries'
import {
  SUGGESTED_MCP_CONNECTIONS,
  type SuggestedMCPConnection
} from '@/app/integrations/mcp/suggested'
import { useWelcomeIdeas } from '@/app/onboarding/ideas'

/** The libraries as saved, with what the welcome asked to be done with them. */
function library(states: Partial<Record<SuggestedMCPConnection['key'], ReferenceLibraryState>>) {
  const saved = ref(states)
  const calls: string[] = []
  const ideas = useWelcomeIdeas({
    libraries: computed<ReferenceLibrary[]>(() =>
      SUGGESTED_MCP_CONNECTIONS.map((suggestion) => ({
        ...suggestion,
        state: saved.value[suggestion.key] ?? 'available',
        error: ''
      }))
    ),
    connected: computed(() => false),
    connect: async ({ key }) => {
      calls.push(`connect ${key}`)
      saved.value = { ...saved.value, [key]: 'connected' }
    },
    turn: async ({ key }, on) => {
      calls.push(`turn ${key} ${on ? 'on' : 'off'}`)
    },
    refresh: async () => undefined
  })
  const state = (key: string) => ideas.libraries.value.find((item) => item.key === key)
  return { ideas, calls, state }
}

test('the free library stands on, and is connected only when the person continues', async () => {
  const { ideas, calls, state } = library({})
  expect(state('inspo')?.state).toBe('connected')
  expect(state('mobbin')?.state).toBe('available')
  expect([calls, ideas.names.value]).toEqual([[], []])

  await ideas.keep()
  expect([calls, ideas.names.value]).toEqual([['connect inspo'], ['Inspo']])
})

test('switched off, it is never connected', async () => {
  const { ideas, calls, state } = library({})
  const inspo = state('inspo')
  if (!inspo) throw new Error('Inspo is not offered')
  await ideas.turn(inspo, false)
  expect(state('inspo')?.state).toBe('off')
  await ideas.keep()
  expect(calls).toEqual([])
})

test('a library connected before is switched for real, and one switched off stays off', async () => {
  const { ideas, calls, state } = library({ inspo: 'off', refero: 'connected' })
  const refero = state('refero')
  if (!refero) throw new Error('Refero is not offered')
  await ideas.turn(refero, false)
  await ideas.keep()
  expect(calls).toEqual(['turn refero off'])
})
