import { describe, expect, test } from 'bun:test'

import {
  planOnboarding,
  roleChoiceKey,
  roleOptions,
  uncoveredGoals,
  type OnboardingAccess,
  type OnboardingAnswers,
  type PlannedModel,
  type PlannedRole,
  type PlannedRoles
} from '@/app/ai/models/settings/onboarding/plan'

import { defaultModel, isFastToolModel } from '#tests/helpers/ai/model-catalog'

const DESIGN = ['design' as const]
const BOTH = ['design' as const, 'vision' as const]

type Asked = Omit<OnboardingAnswers, 'access'> & { current?: PlannedRoles; inBrowser?: boolean }

/** The plan for someone with this access, in the desktop app unless `inBrowser`. */
function plan(access: OnboardingAccess[], asked: Asked = { goals: DESIGN }) {
  const { current, inBrowser = false, ...answers } = asked
  return planOnboarding({ access, ...answers }, { agentsAvailable: !inBrowser, current })
}

/** A role by who takes it, and the model where the catalog says which. */
function who(role: PlannedRole): string | null {
  if (role === null || role === 'design') return role
  return role.modelID ? `${role.providerID} ${role.modelID}` : role.providerID
}
const standard = (providerID: string) => `${providerID} ${defaultModel(providerID)}`

function isFast(role: PlannedRole, providerID: string): boolean {
  if (role === null || role === 'design' || role.providerID !== providerID) return false
  return isFastToolModel(providerID, role.modelID)
}

describe('design and vision', () => {
  test.each<[string, OnboardingAccess[], Asked, string | null, string | null]>([
    ['an agent designs', ['acp:codex'], { goals: DESIGN }, 'acp:codex', null],
    [
      'an agent does not run in the browser',
      ['acp:claude-code', 'openai'],
      { goals: DESIGN, inBrowser: true },
      standard('openai'),
      null
    ],
    [
      'a model that sees does both',
      ['anthropic'],
      { goals: BOTH },
      standard('anthropic'),
      'design'
    ],
    [
      'an account looks for an agent',
      ['acp:claude-code', 'google'],
      { goals: BOTH },
      'acp:claude-code',
      standard('google')
    ],
    ['and for Pi', ['harness:pi', 'openai'], { goals: BOTH }, 'harness:pi', standard('openai')],
    ['an agent alone sees nothing', ['acp:codex'], { goals: BOTH }, 'acp:codex', null],
    [
      'OpenRouter fills in once it may',
      ['acp:codex'],
      { goals: BOTH, payByUse: true },
      'acp:codex',
      standard('openrouter')
    ],
    [
      'even with nothing else',
      [],
      { goals: DESIGN, payByUse: true, inBrowser: true },
      standard('openrouter'),
      null
    ],
    ['nothing gives nothing', [], { goals: BOTH }, null, null],
    [
      'a server is not presumed to see',
      ['openai-compatible'],
      { goals: BOTH },
      'openai-compatible',
      null
    ],
    [
      'a server that sees does both',
      ['openai-compatible'],
      { goals: BOTH, serverVision: true },
      'openai-compatible',
      'design'
    ],
    [
      'and goes before a paid account',
      ['acp:codex', 'openai', 'openai-compatible'],
      { goals: BOTH, serverVision: true },
      'acp:codex',
      'openai-compatible'
    ],
    ['only what was asked for', ['openai'], { goals: ['vision'] }, null, standard('openai')]
  ])('%s', (_case, access, asked, design, vision) => {
    const planned = plan(access, asked)
    expect(who(planned.design)).toBe(design)
    if (asked.goals.includes('vision')) expect(who(planned.vision)).toBe(vision)
  })

  test('asks to connect what the roles need, design first', () => {
    const connections = (...access: OnboardingAccess[]) => plan(access, { goals: BOTH }).connections
    expect(connections('acp:codex')).toEqual(['acp:codex'])
    expect(connections('anthropic')).toEqual(['anthropic'])
    expect(connections('google', 'acp:claude-code')).toEqual(['acp:claude-code', 'google'])
    expect(connections()).toEqual([])
  })
})

describe('the models set today', () => {
  const today = (
    providerID: PlannedModel['providerID'],
    profileId: PlannedModel['profileId']
  ): PlannedModel => ({
    providerID,
    profileId,
    modelID: 'chosen-by-hand',
    name: 'Chosen by hand',
    capabilities: ['tools', 'vision']
  })
  const opus = today('anthropic', 'model-opus')
  // Setup does not offer this provider, so nobody can untick it.
  const elsewhere = today('kalka', 'model-elsewhere')
  const none: PlannedRoles = { design: null, vision: null, review: null, fast: null }

  test('stay while the access to them does', () => {
    const current = { ...none, design: opus }
    const kept = plan(['anthropic'], { goals: DESIGN, current })
    expect(kept.design).toBe(opus)
    expect(kept.connections).toEqual([])
    const changed = plan(['openai'], { goals: DESIGN, current })
    expect(changed.design).toMatchObject({ providerID: 'openai' })
    expect(changed.design).not.toHaveProperty('profileId')
  })

  test('stay when setup does not offer their provider', () => {
    const current = { ...none, vision: elsewhere }
    const planned = plan(['openai-compatible'], { goals: BOTH, current })
    expect(planned.vision).toBe(elsewhere)
    expect(planned.connections).toEqual(['openai-compatible'])
  })

  test('stay for vision when nothing else can do it', () => {
    const planned = plan(['acp:codex'], { goals: BOTH, current: { ...none, vision: opus } })
    expect(who(planned.design)).toBe('acp:codex')
    expect(planned.vision).toBe(opus)
  })

  test('stay for review and fast work, which setup does not ask about, none included', () => {
    const current: PlannedRoles = { ...none, fast: 'design' }
    expect(plan(['openrouter'], { goals: DESIGN, current })).toMatchObject({
      review: null,
      fast: 'design'
    })
  })
})

describe('review and fast work', () => {
  test('go to the design model, and to its quicker sibling where there is one', () => {
    const openRouter = plan(['openrouter'])
    expect(openRouter.review).toBe('design')
    expect(isFast(openRouter.fast, 'openrouter')).toBe(true)
    expect(plan(['anthropic']).fast).toBe('design')
  })

  test('go to the model found for vision next to an agent, or to nobody', () => {
    const helped = plan(['acp:codex', 'openai'], { goals: BOTH })
    expect(who(helped.review)).toBe(standard('openai'))
    expect(isFast(helped.fast, 'openai')).toBe(true)
    expect(plan(['acp:codex'])).toMatchObject({ review: null, fast: null })
  })
})

describe('the menu of a role', () => {
  const besideAgent = plan(['acp:claude-code', 'openrouter'], { goals: BOTH })

  test('has the agent for design only', () => {
    const [design, review] = (['design', 'review'] as const).map((role) =>
      roleOptions(role, besideAgent).map(roleChoiceKey)
    )
    expect(design).toContain('acp:claude-code::')
    expect(review).not.toContain('acp:claude-code::')
  })

  test('has for vision only models that read images, or none', () => {
    const [none, ...models] = roleOptions('vision', besideAgent)
    expect(none).toBeNull()
    expect(models).not.toBeEmpty()
    // The design model is an agent here, so there is no following it.
    expect(models).not.toContain('design')
    expect(models).toSatisfy((options: PlannedRole[]) =>
      options.every(
        (option) => typeof option === 'object' && option?.capabilities.includes('vision')
      )
    )
  })

  test('starts with following the design model, where the role can', () => {
    expect(roleOptions('fast', plan(['openrouter'])).slice(0, 2)).toEqual(['design', null])
  })
})

test('a goal is uncovered until the access covers it, whatever paying by use would add', () => {
  const uncovered = (access: OnboardingAccess[], payByUse = false) =>
    uncoveredGoals({ goals: BOTH, access, payByUse }, { agentsAvailable: true })
  expect(uncovered([])).toEqual(BOTH)
  expect(uncovered(['acp:codex'])).toEqual(['vision'])
  expect(uncovered(['acp:codex'], true)).toEqual(['vision'])
  expect(uncovered(['anthropic'])).toEqual([])
})
