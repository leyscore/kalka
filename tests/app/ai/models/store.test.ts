import { expect, test } from 'bun:test'

import { needsServerAddress, parseAIModelSettings } from '@/app/ai/models'
import type { AIModelRoleAssignment } from '@/app/ai/models/types'

import { connectionTo, modelSettings, savedModel } from '#tests/helpers/ai/model-settings'

const openRouter = connectionTo('openrouter')
const writer = savedModel('writer', 'openrouter', { capabilities: ['tools'] })
const seer = savedModel('seer', 'openrouter')
const saved = modelSettings([openRouter], [writer, seer], { review: 'design' })

test('settings that make sense are read as they are', () => {
  expect(parseAIModelSettings(saved)).toEqual(saved)
})

test.each([
  ['nothing', null],
  ['a text', 'settings'],
  ['a later version', { ...saved, version: 2 }],
  ['no model', { ...saved, models: [] }]
])('%s is not settings', (_case, stored) => {
  expect(parseAIModelSettings(stored)).toBeNull()
})

test('what is damaged or leads nowhere is left out, without losing the rest', () => {
  const unknown = { ...openRouter, id: 'connection-unknown', providerID: 'unknown-provider' }
  const parsed = parseAIModelSettings({
    ...saved,
    connections: [unknown, { ...openRouter, id: '' }, 'connection', openRouter],
    models: [
      savedModel('orphan', 'openai'),
      { ...writer, id: 'model-lost', connectionId: unknown.id },
      { ...writer, id: 'profile-writer' },
      null,
      writer
    ]
  })
  expect(parsed).toMatchObject({ connections: [openRouter], models: [writer] })
  expect(parsed?.models).toHaveLength(1)
})

test('a field that makes no sense takes its usual value', () => {
  const parsed = parseAIModelSettings({
    ...saved,
    connections: [{ ...openRouter, customAPIType: 'soap', customBaseURL: 7 }],
    models: [
      {
        id: 'model-bare',
        connectionId: openRouter.id,
        maxOutputTokens: 1_000_000,
        capabilities: ['vision', 'tools', 'vision', 'audio']
      }
    ]
  })
  expect(parsed?.connections).toEqual([openRouter])
  expect(parsed?.models).toEqual([
    savedModel('bare', 'openrouter', {
      name: 'Model',
      modelID: '',
      maxOutputTokens: 128_000,
      capabilities: ['vision', 'tools']
    })
  ])
})

test('a role goes only to a model that is there and can take it', () => {
  const roles = { design: 'model-gone', review: seer.id, fast: 'model-gone', vision: 'design' }
  // The first model takes over design, and it does not read images.
  expect(parseAIModelSettings({ ...saved, assignments: roles })?.assignments).toEqual({
    design: writer.id,
    // Settings saved before added agents had a model of their own have them follow Design.
    team: 'design',
    review: seer.id,
    fast: null,
    vision: null
  })
})

test('added agents take a model that draws, or none', () => {
  const reader = savedModel('reader', 'openrouter', { capabilities: ['vision'] })
  const read = (team: AIModelRoleAssignment) =>
    parseAIModelSettings(modelSettings([openRouter], [writer, seer, reader], { team }))?.assignments
      .team
  expect(read(seer.id)).toBe(seer.id)
  expect(read(reader.id)).toBeNull()
})

test('only a compatible server needs an address', () => {
  for (const providerID of ['openai-compatible', 'anthropic-compatible'] as const) {
    const server = connectionTo(providerID)
    expect(needsServerAddress(server)).toBe(true)
    expect(needsServerAddress({ ...server, customBaseURL: 'http://localhost:11434/v1' })).toBe(
      false
    )
  }
  expect(needsServerAddress(openRouter)).toBe(false)
})
