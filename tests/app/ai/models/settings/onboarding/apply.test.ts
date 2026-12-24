import { describe, expect, test } from 'bun:test'

import { parseAIModelSettings, type AIModelSettings } from '@/app/ai/models'
import {
  applyOnboardingPlan,
  isUnconfiguredModelSettings,
  type OnboardingServer
} from '@/app/ai/models/settings/onboarding/apply'
import { currentOnboardingModels } from '@/app/ai/models/settings/onboarding/current'
import { planOnboarding, type OnboardingAccess } from '@/app/ai/models/settings/onboarding/plan'

import { defaultModel, isFastToolModel } from '#tests/helpers/ai/model-catalog'
import {
  connectionTo,
  freshInstall,
  modelSettings,
  savedModel
} from '#tests/helpers/ai/model-settings'

const LOCAL_SERVER = 'http://localhost:11434/v1'

/** Runs setup for someone with this access, and gives the settings with each role's model. */
function setUp(
  before: AIModelSettings,
  access: OnboardingAccess[],
  goals: ('design' | 'vision')[] = ['design'],
  server?: OnboardingServer
) {
  const situation = { agentsAvailable: true, current: currentOnboardingModels(before) }
  const untouched = structuredClone(before)
  const { settings, connectionIds } = applyOnboardingPlan(
    before,
    planOnboarding({ goals, access }, situation),
    { 'openai-compatible': server }
  )
  expect(before).toEqual(untouched)
  const { assignments, models } = settings
  const modelOf = (id: string | null) => models.find((model) => model.id === id)
  return { settings, connectionIds, assignments, modelOf }
}

/** Someone who chose Opus themselves, and no model for fast work. */
function opusUser(capabilities: ('tools' | 'vision')[] = ['tools', 'vision']): AIModelSettings {
  const opus = savedModel('claude-opus-5', 'anthropic', {
    capabilities,
    maxOutputTokens: 32_000,
    thinkingLevel: 'high'
  })
  return modelSettings([connectionTo('anthropic')], [opus], {
    review: opus.id,
    vision: capabilities.includes('vision') ? 'design' : null
  })
}

describe('setting up a fresh install', () => {
  test('puts the planned models in place of the empty one', () => {
    const { settings, assignments, modelOf, connectionIds } = setUp(
      freshInstall(),
      ['openrouter'],
      ['design', 'vision']
    )
    expect(settings.connections).toEqual([
      expect.objectContaining({ id: connectionIds.openrouter, providerID: 'openrouter' })
    ])
    expect(settings.models).toHaveLength(2)
    expect(modelOf(assignments.design)).toMatchObject({
      connectionId: connectionIds.openrouter,
      modelID: defaultModel('openrouter'),
      capabilities: ['tools', 'vision']
    })
    expect(assignments).toMatchObject({ review: 'design', vision: 'design' })
    expect(isFastToolModel('openrouter', modelOf(assignments.fast)?.modelID ?? '')).toBe(true)
  })

  test('gives settings that read back as they were written', () => {
    const { settings } = setUp(freshInstall(), ['acp:claude-code', 'google'], ['design', 'vision'])
    expect(parseAIModelSettings(settings)).toEqual(settings)
  })

  test('leaves empty what an agent cannot do', () => {
    const { settings, assignments } = setUp(freshInstall(), ['acp:codex'])
    expect(assignments).toMatchObject({ review: null, fast: null, vision: null })
    expect(parseAIModelSettings(settings)?.assignments).toEqual(assignments)
  })

  test('keeps the address and the model typed for a server', () => {
    const typed = { customBaseURL: ` ${LOCAL_SERVER} `, customModelID: 'qwen3-coder:30b' }
    const { settings } = setUp(freshInstall(), ['openai-compatible'], ['design'], typed)
    expect(settings.connections.map(({ customBaseURL }) => customBaseURL)).toEqual([LOCAL_SERVER])
    expect(settings.models.map(({ name, customModelID }) => [name, customModelID])).toEqual([
      ['qwen3-coder:30b', 'qwen3-coder:30b']
    ])
  })
})

describe('setting up over models already there', () => {
  test('changes nothing when they do what was asked, however often it runs', () => {
    const before = opusUser()
    const sonnet = savedModel('claude-sonnet-5', 'anthropic', {
      maxOutputTokens: 64_000,
      thinkingLevel: 'low'
    })
    before.models.push(sonnet)
    // Setup never asks about review and fast work: none, once chosen, stays none.
    before.assignments = { ...before.assignments, design: sonnet.id, vision: null }

    for (const settings of [before, opusUser()]) {
      const once = setUp(settings, ['anthropic'])
      expect(once.settings).toEqual(settings)
      expect(once.connectionIds).toEqual({})
      expect(setUp(once.settings, ['anthropic']).settings).toEqual(settings)
    }
  })

  test('takes a model of the catalog the person already added', () => {
    const before = freshInstall()
    const sonnet = savedModel(defaultModel('anthropic'), 'anthropic', {
      name: 'Sonnet',
      maxOutputTokens: 64_000,
      thinkingLevel: 'low'
    })
    before.connections.push(connectionTo('anthropic'))
    before.models.push(sonnet)
    const { assignments, modelOf, connectionIds } = setUp(before, ['anthropic'])
    expect(modelOf(assignments.design)).toEqual(sonnet)
    expect(connectionIds).toEqual({ anthropic: 'connection-anthropic' })
  })

  test('keeps a model that reads images when only that is asked for', () => {
    expect(setUp(opusUser(), ['openai'], ['vision']).settings).toEqual(opusUser())
  })

  test('does not count on a model that was told it cannot read images', () => {
    const before = opusUser(['tools'])
    const blind = savedModel('gpt', 'openai', {
      modelID: '',
      customModelID: 'gpt-5.6',
      capabilities: ['tools']
    })
    before.connections.push(connectionTo('openai'))
    before.models.push(blind)
    const { assignments, modelOf } = setUp(before, ['openai'], ['vision'])
    expect(assignments.vision).not.toBe(blind.id)
    expect(modelOf(assignments.vision)?.capabilities).toContain('vision')
  })

  test('takes the vision role from a model that cannot read images', () => {
    const before = opusUser(['tools'])
    before.assignments.vision = before.assignments.design
    expect(setUp(before, []).assignments.vision).toBeNull()
  })
})

test('only the empty model of a fresh install counts as nothing set up', () => {
  const withServer = freshInstall()
  withServer.connections[0].customBaseURL = LOCAL_SERVER
  expect([freshInstall(), opusUser(), withServer].map(isUnconfiguredModelSettings)).toEqual([
    true,
    false,
    false
  ])
})
