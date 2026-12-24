import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { omit } from 'es-toolkit'

import { reasoningCallSettings } from '@/app/ai/chat/reasoning'
import {
  aiModelSettings,
  canRemoveModelProfile,
  createAIModelRuntime,
  createModelProfileDraft,
  designModelProfiles,
  modelSettingsSnapshot,
  parseAIModelSettings,
  removeModelProfile,
  replaceAIModelSettings,
  resolveAIModelRole,
  saveModelProfileDraft,
  setModelConnectionAPIKey,
  setModelRoleAssignment,
  type AIModelProfileDraft,
  type AIModelRole,
  type AIModelRoleAssignment,
  type AIModelSettings
} from '@/app/ai/models'
import { appCredentialRefs } from '@/app/settings/credentials/persistence'

import { connectionTo, modelSettings, savedModel } from '#tests/helpers/ai/model-settings'

const artist = savedModel('artist', 'anthropic')
/** Draws too, but does not read images. */
const quick = savedModel('quick', 'google', { capabilities: ['tools'] })
/** Neither draws nor reads images. */
const writer = savedModel('writer', 'google', { capabilities: [] })
/** An agent of its own rather than a model that Kalka asks. */
const agent = savedModel('agent', 'acp:claude-code', { capabilities: ['tools'] })

/** Settings with these models, which the first one designs with. */
function settingsOf(
  models: AIModelSettings['models'],
  roles: Partial<AIModelSettings['assignments']> = {}
) {
  const providers = (['anthropic', 'google', 'acp:claude-code'] as const).map((provider) =>
    connectionTo(provider)
  )
  const used = new Set(models.map(({ connectionId }) => connectionId))
  return modelSettings(
    providers.filter(({ id }) => used.has(id)),
    models,
    roles
  )
}

const FOLLOWING = { team: 'design', review: 'design', vision: 'design' } as const

let before = modelSettingsSnapshot()
beforeEach(() => {
  before = modelSettingsSnapshot()
  replaceAIModelSettings(settingsOf([artist, quick], { ...FOLLOWING, fast: quick.id }))
})
afterEach(() => replaceAIModelSettings(before))

/** The name of the model that takes a role. */
const taking = (role: AIModelRole) => resolveAIModelRole(role)?.profile.name

describe('a role is taken', () => {
  test('by its own model, or by the one that designs', () => {
    expect(resolveAIModelRole('review')).toEqual({
      profile: artist,
      connection: connectionTo('anthropic')
    })
    expect(resolveAIModelRole('fast')).toEqual({
      profile: quick,
      connection: connectionTo('google')
    })
  })

  test('by no model that cannot do it', () => {
    setModelRoleAssignment('design', quick.id)
    const inVain: AIModelRoleAssignment[] = [quick.id, 'design', null]
    for (const model of inVain) {
      setModelRoleAssignment('vision', model)
      expect(taking('vision')).toBeUndefined()
    }
  })

  test('to design, by any saved model that draws', () => {
    replaceAIModelSettings(settingsOf([artist, quick, writer]))
    expect(designModelProfiles()).toEqual([artist, quick])
    for (const { id, name } of [quick, artist]) {
      setModelRoleAssignment('design', id)
      expect(taking('design')).toBe(name)
    }
    setModelRoleAssignment('design', writer.id)
    expect(taking('design')).toBe('artist')
  })

  test('by an agent only to design', () => {
    replaceAIModelSettings(settingsOf([artist, agent]))
    setModelRoleAssignment('review', agent.id)
    expect(taking('review')).toBeUndefined()
    setModelRoleAssignment('design', agent.id)
    expect(taking('design')).toBe('agent')
    setModelRoleAssignment('fast', 'design')
    expect(taking('fast')).toBeUndefined()
  })
})

describe('when another model designs', () => {
  const nobody = { team: null, review: null, fast: null, vision: null }

  test('it takes the roles that the agent before it could not', () => {
    replaceAIModelSettings(settingsOf([agent, artist], nobody))
    setModelRoleAssignment('design', artist.id)
    expect(aiModelSettings.value.assignments).toEqual({
      ...FOLLOWING,
      design: artist.id,
      fast: 'design'
    })
    expect(taking('vision')).toBe('artist')
  })

  test('it leaves empty those that the one before could have taken', () => {
    replaceAIModelSettings(settingsOf([quick, artist], nobody))
    setModelRoleAssignment('design', artist.id)
    expect(aiModelSettings.value.assignments).toMatchObject({
      review: null,
      fast: null,
      vision: 'design'
    })
  })
})

describe('a model that is saved', () => {
  const save = (fields: Partial<AIModelProfileDraft>, edited?: string) =>
    saveModelProfileDraft(Object.assign(createModelProfileDraft(edited), fields))

  test('is reached by a connection to its provider that is there', () => {
    const { connections } = modelSettingsSnapshot()
    const added = save({ name: 'Reviewer', providerID: 'anthropic', modelID: 'claude-opus' })
    expect(added.connectionId).toBe('connection-anthropic')
    expect(modelSettingsSnapshot().connections).toEqual(connections)
  })

  test('can be one of several of an agent, each with its own model and thinking', () => {
    const choices = [
      { customModelID: 'anthropic/claude-sonnet', thinkingLevel: 'medium' },
      { customModelID: 'own/model', thinkingLevel: 'high' }
    ] as const
    for (const choice of choices)
      expect(save({ name: 'Pi', providerID: 'harness:pi', modelID: '', ...choice })).toMatchObject(
        choice
      )
  })

  test('keeps how much it thinks, and gets a limit of tokens that makes sense', () => {
    expect(createModelProfileDraft(quick.id).thinkingLevel).toBe('default')
    const saved = save({ thinkingLevel: 'off', maxOutputTokens: Number.NaN }, quick.id)
    expect(saved).toMatchObject({ thinkingLevel: 'off', maxOutputTokens: 16_384 })
    expect(createModelProfileDraft(quick.id).thinkingLevel).toBe('off')
  })

  test('has its thinking read from the fields that older versions wrote', () => {
    const older = (fields: object) => ({ ...omit(quick, ['thinkingLevel']), ...fields })
    const parsed = parseAIModelSettings({
      ...settingsOf([quick]),
      models: [
        older({ id: 'model-pi', harnessThinkingLevel: 'high' }),
        older({ reasoningEffort: 'none' })
      ]
    })
    expect(parsed?.models.map(({ thinkingLevel }) => thinkingLevel)).toEqual(['high', 'off'])
  })
})

describe('a model that is removed', () => {
  test('leaves its roles to the others, and takes its connection along', () => {
    expect(canRemoveModelProfile(artist.id)).toBe(true)
    removeModelProfile(artist.id)
    const { assignments, connections } = modelSettingsSnapshot()
    expect(assignments).toMatchObject({ design: quick.id, vision: null })
    expect(connections).toEqual([connectionTo('google')])
  })

  test('is not the only one that can design', () => {
    replaceAIModelSettings(settingsOf([artist, writer]))
    const removable = [artist.id, writer.id, 'missing'].filter(canRemoveModelProfile)
    expect(removable).toEqual([writer.id])
    removeModelProfile(artist.id)
    expect(modelSettingsSnapshot().models).toEqual([artist, writer])
    expect(taking('design')).toBe('artist')
  })
})

test.each([
  ['anthropic', 'high', { reasoning: 'high' }],
  ['google', 'off', { reasoning: 'none' }],
  ['openai-compatible', 'xhigh', { reasoning: 'xhigh' }],
  ['openrouter', 'low', { providerOptions: { openrouter: { reasoning: { effort: 'low' } } } }],
  ['anthropic', 'default', {}]
] as const)('%s is asked for %s thinking in its own words', (provider, level, settings) => {
  expect(reasoningCallSettings(provider, level)).toEqual(settings)
})

describe('the key of a connection', () => {
  test('is kept with the others of the app', () => {
    const profiles = appCredentialRefs().map((ref) => ('profileId' in ref ? ref.profileId : ''))
    expect(profiles).toEqual(expect.arrayContaining(['connection-anthropic', 'connection-google']))
  })

  test('reaches the model without being shown to who runs it', async () => {
    await setModelConnectionAPIKey('connection-anthropic', 'a-secret')
    try {
      const runtime = await createAIModelRuntime('review')
      expect([runtime?.kind, runtime?.role.profile]).toEqual(['direct', artist])
      expect(runtime).not.toHaveProperty('apiKey')
    } finally {
      await setModelConnectionAPIKey('connection-anthropic', '')
    }
  })

  test('is needed for a provider on the web, and not for a server of your own', async () => {
    const local = savedModel('local', 'openai-compatible', { capabilities: ['tools'] })
    const server = connectionTo('openai-compatible', { customBaseURL: 'http://localhost:1234' })
    const { connections } = settingsOf([artist])
    replaceAIModelSettings(
      modelSettings([...connections, server], [artist, local], { review: 'design', fast: local.id })
    )
    expect((await createAIModelRuntime('fast'))?.kind).toBe('direct')
    await expect(createAIModelRuntime('review')).rejects.toThrow('Credential is unavailable')
  })
})
