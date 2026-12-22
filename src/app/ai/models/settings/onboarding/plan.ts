import { uniqBy } from 'es-toolkit/array'

import { AI_PROVIDERS, type AIProviderID, type ModelOption } from '@kalka/core/constants'

import { modelProviderName } from '@/app/ai/models/provider-name'
import type { AIModelCapability, AIModelProfileId, AIModelRole } from '@/app/ai/models/types'

/** What setup asks for. The two other roles are worked out from it, and changed in Settings. */
export const ONBOARDING_GOALS = ['design', 'vision'] as const

/** Agents installed on this computer: each brings its own subscription and picks its model. */
export const ONBOARDING_AGENTS = [
  'acp:claude-code',
  'acp:codex',
  'acp:gemini-cli',
  'harness:pi'
] as const
/** Accounts with an API key, the first one a person has being the one used. */
export const ONBOARDING_API_PROVIDERS = ['anthropic', 'openai', 'google', 'openrouter'] as const
/** Accounts fewer people have, kept folded away. */
export const ONBOARDING_MORE_API_PROVIDERS = ['deepseek', 'zai', 'minimax'] as const
/** Any server with an OpenAI-style API: on this computer, or a company's own. */
export const ONBOARDING_SERVER_PROVIDER = 'openai-compatible'
/** Where to send someone with no account yet: one place to pay for every vendor's models. */
export const ONBOARDING_METERED_PROVIDER = 'openrouter'

const ACCOUNTS = [...ONBOARDING_API_PROVIDERS, ...ONBOARDING_MORE_API_PROVIDERS]
/** Every way in to a model, best first: what is paid for already, then what is billed by use. */
const FOR_DESIGN = [...ONBOARDING_AGENTS, ...ACCOUNTS, ONBOARDING_SERVER_PROVIDER] as const
/** Agents only design. A server that sees images costs nothing more, so it goes first. */
const FOR_VISION = [ONBOARDING_SERVER_PROVIDER, ...ACCOUNTS] as const

export type OnboardingGoal = (typeof ONBOARDING_GOALS)[number]
export type OnboardingAccess = (typeof FOR_DESIGN)[number]
export type OnboardingSpending = 'existing' | 'metered'

export interface OnboardingAnswers {
  goals: OnboardingGoal[]
  access: OnboardingAccess[]
  /** With `metered`, OpenRouter fills in for what the chosen access cannot do. */
  spending: OnboardingSpending
  /** Nobody can tell from outside whether a server's model sees images, so setup asks. */
  serverVision?: boolean
}

export interface PlannedModel {
  providerID: AIProviderID
  /** Its ID in the catalog. Empty for an agent or a server, which say themselves what runs. */
  modelID: string
  name: string
  capabilities: AIModelCapability[]
  /** Present on a model the settings already hold. */
  profileId?: AIModelProfileId
}

/** What a role runs on: a model of its own, the design model, or nothing at all. */
export type PlannedRole = PlannedModel | 'design' | null

interface PlannedRoles {
  /** With `null`, the design model set today stays. */
  design: PlannedModel | null
  vision: PlannedRole
  review: PlannedRole
  fast: PlannedRole
}

export interface OnboardingPlan extends PlannedRoles {
  /** What has to be connected first, in the order the roles need it. */
  connections: OnboardingAccess[]
}

export interface CurrentOnboardingModels extends PlannedRoles {
  /** A fresh install has empty roles too, but nobody chose them. */
  configured: boolean
}

export interface PlanOptions {
  /** Only the desktop app can start an agent. */
  agentsAvailable: boolean
  current?: CurrentOnboardingModels
}

export const NOTHING_CONFIGURED: Readonly<CurrentOnboardingModels> = {
  configured: false,
  design: null,
  vision: null,
  review: null,
  fast: null
}

export function isOnboardingAccess(providerID: string): providerID is OnboardingAccess {
  return FOR_DESIGN.some((access) => access === providerID)
}

export function isOnboardingAgent(providerID: string): boolean {
  return providerID === 'harness:pi' || providerID.startsWith('acp:')
}

/** The model a role names itself, leaving out one that borrows the design model. */
function ownModel(role: PlannedRole): PlannedModel | null {
  return role === 'design' ? null : role
}

/** The models the roles name themselves, design first. */
export function namedModels({ design, vision, review, fast }: PlannedRoles): PlannedModel[] {
  return [design, vision, review, fast].map(ownModel).filter((model) => model !== null)
}

const seesImages = (model: PlannedModel) => model.capabilities.includes('vision')
const usesTools = (model: PlannedModel) => model.capabilities.includes('tools')
const runsOnAgent = (model: PlannedModel) => isOnboardingAgent(model.providerID)

function catalogOf(providerID: AIProviderID) {
  return AI_PROVIDERS.find(({ id }) => id === providerID)
}

function listed(
  providerID: AIProviderID,
  { id, name, capabilities = ['tools'] }: ModelOption
): PlannedModel {
  return { providerID, modelID: id, name, capabilities: [...capabilities] }
}

/** The model to start with through a way in: its default, or whichever one it runs itself. */
function startingModel(providerID: OnboardingAccess, serverVision = false): PlannedModel {
  const catalog = catalogOf(providerID)
  const preset = catalog?.models.find(({ id }) => id === catalog.defaultModel)
  if (preset) return listed(providerID, preset)
  const sees = serverVision && providerID === ONBOARDING_SERVER_PROVIDER
  return {
    providerID,
    modelID: '',
    name: modelProviderName(providerID),
    capabilities: sees ? ['tools', 'vision'] : ['tools']
  }
}

/** The same vendor's cheap, quick model, where its catalog names another one than `model`. */
function quickerThan(model: PlannedModel): PlannedModel | null {
  const quick = catalogOf(model.providerID)?.models.find(
    ({ tag, capabilities }) => tag === 'Fast' && capabilities?.includes('tools')
  )
  return quick && quick.id !== model.modelID ? listed(model.providerID, quick) : null
}

/** An agent lends its model to no other role, and only a model that sees can do vision. */
export function canFollowDesign(role: AIModelRole, design: PlannedModel | null): boolean {
  if (!design || runsOnAgent(design)) return false
  return role === 'vision' ? seesImages(design) : true
}

/**
 * Finds each role a model. What is set today comes first, then what the person said they have,
 * then OpenRouter if they agreed to pay for it. A role setup did not ask about changes only when
 * it has to.
 */
export function planOnboarding(answers: OnboardingAnswers, options: PlanOptions): OnboardingPlan {
  const { agentsAvailable, current = NOTHING_CONFIGURED } = options
  const usable = new Set<string>(
    answers.access.filter((access) => agentsAvailable || !isOnboardingAgent(access))
  )

  /** A model set today is left alone unless the person unticked the way in to it. */
  function stays(model: PlannedModel | null): model is PlannedModel {
    if (!model) return false
    return usable.has(model.providerID) || !isOnboardingAccess(model.providerID)
  }

  function obtain(ways: readonly OnboardingAccess[], suits: (model: PlannedModel) => boolean) {
    const open = ways.filter((way) => usable.has(way))
    if (answers.spending === 'metered') open.push(ONBOARDING_METERED_PROVIDER)
    return open.map((way) => startingModel(way, answers.serverVision)).find(suits) ?? null
  }

  function planDesign(): PlannedModel | null {
    if (!answers.goals.includes('design') || stays(current.design)) return current.design
    return obtain(FOR_DESIGN, () => true)
  }
  const design = planDesign()

  function planVision(): PlannedRole {
    const today = ownModel(current.vision)
    if (!answers.goals.includes('vision')) return current.vision
    if (stays(today)) return today
    if (canFollowDesign('vision', design)) return 'design'
    // Rather than nothing, the model set today, even without the access it came from.
    return obtain(FOR_VISION, seesImages) ?? today
  }
  const vision = planVision()

  const follows = canFollowDesign('review', design)
  const beside = ownModel(vision)

  /** Setup does not ask about this role: what it is set to stands, `null` too, if it still works. */
  function unasked(role: 'review' | 'fast', proposal: PlannedRole): PlannedRole {
    const today = current[role]
    if (!current.configured) return proposal
    const works = today === 'design' ? follows : !today || !runsOnAgent(today)
    return works ? today : proposal
  }

  // Next to an agent, the model found for vision is the only one that can do the other work.
  const helper = beside && usesTools(beside) ? beside : null
  const lead = follows ? design : beside
  const roles: PlannedRoles = {
    design,
    vision,
    review: unasked('review', follows ? 'design' : helper),
    fast: unasked('fast', (lead && quickerThan(lead)) ?? (follows ? 'design' : beside))
  }
  return { ...roles, connections: planConnections(roles) }
}

/** The ways in that still have to be connected: a model already set has its connection. */
export function planConnections(roles: PlannedRoles): OnboardingAccess[] {
  const missing = namedModels(roles).filter(({ profileId }) => !profileId)
  const ways = new Set(missing.map(({ providerID }) => providerID))
  return [...ways].filter(isOnboardingAccess)
}

/** The goals the chosen access leaves without a model, before OpenRouter fills in. */
export function uncoveredGoals(answers: OnboardingAnswers, options: PlanOptions): OnboardingGoal[] {
  const plan = planOnboarding({ ...answers, spending: 'existing' }, options)
  return answers.goals.filter((goal) => !plan[goal])
}

/** Names a choice in a role's menu; the same choice always gets the same name. */
export function roleChoiceKey(choice: PlannedRole): string {
  if (!choice) return '__none__'
  if (choice === 'design') return '__design__'
  return choice.profileId ?? `${choice.providerID}::${choice.modelID}`
}

/**
 * What a role can be set to: the models set today, those of the plan, and the rest of what its
 * vendors list. A role other than design can also follow the design model, or run on nothing.
 */
export function roleOptions(
  role: AIModelRole,
  plan: OnboardingPlan,
  configured: PlannedModel[]
): PlannedRole[] {
  const catalog = plan.connections.flatMap((providerID) =>
    (catalogOf(providerID)?.models ?? [])
      // A vendor whose models say nothing of what they can do offers only the planned one.
      .filter(({ capabilities }) => capabilities)
      .map((model) => listed(providerID, model))
  )
  const fits = role === 'vision' ? seesImages : usesTools
  const models = uniqBy(
    [...configured, ...namedModels(plan), ...catalog].filter(fits),
    roleChoiceKey
  )
  if (role === 'design') return models
  const others: PlannedRole[] = [null, ...models.filter((model) => !runsOnAgent(model))]
  return canFollowDesign(role, plan.design) ? ['design', ...others] : others
}
