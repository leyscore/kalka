import { uniqBy } from 'es-toolkit/array'

import { AI_PROVIDERS, type AIProviderID, type ModelOption } from '@kalka/core/constants'

import { modelProviderName } from '@/app/ai/models/provider-name'
import type { AIModelProfile, SetupModelRole } from '@/app/ai/models/types'

/** What setup asks for. The two other roles are worked out from it, and changed in Settings. */
export const ONBOARDING_GOALS = ['design', 'vision'] as const

/**
 * Every way in to a model, best first: what is paid for already, then what is billed by use.
 * An `agent` is installed on this computer and brings its own subscription and model; an
 * `account` has an API key, a `rarer` one being kept folded away; a `server` is any with an
 * OpenAI-style API, on this computer or a company's own.
 */
const WAYS = {
  'acp:claude-code': 'agent',
  'acp:codex': 'agent',
  'acp:gemini-cli': 'agent',
  'harness:pi': 'agent',
  anthropic: 'account',
  openai: 'account',
  google: 'account',
  openrouter: 'account',
  deepseek: 'rarer',
  zai: 'rarer',
  minimax: 'rarer',
  'openai-compatible': 'server'
} as const satisfies Partial<Record<AIProviderID, 'agent' | 'account' | 'rarer' | 'server'>>

export type OnboardingAccess = keyof typeof WAYS
export type OnboardingGoal = (typeof ONBOARDING_GOALS)[number]

export function isOnboardingAccess(providerID: string): providerID is OnboardingAccess {
  return Object.hasOwn(WAYS, providerID)
}

const FOR_DESIGN = Object.keys(WAYS).filter(isOnboardingAccess)
const waysOfKind = (kind: (typeof WAYS)[OnboardingAccess]) =>
  FOR_DESIGN.filter((way) => WAYS[way] === kind)

export const ONBOARDING_AGENTS = waysOfKind('agent')
export const ONBOARDING_API_PROVIDERS = waysOfKind('account')
export const ONBOARDING_MORE_API_PROVIDERS = waysOfKind('rarer')
export const ONBOARDING_SERVER_PROVIDER = 'openai-compatible'
/** Where to send someone with no account yet: one place to pay for every vendor's models. */
export const ONBOARDING_METERED_PROVIDER = 'openrouter'

/** Agents only design. A server that sees images costs nothing more, so it goes first. */
const FOR_VISION = [
  ONBOARDING_SERVER_PROVIDER,
  ...ONBOARDING_API_PROVIDERS,
  ...ONBOARDING_MORE_API_PROVIDERS
] as const

export interface OnboardingAnswers {
  goals: OnboardingGoal[]
  /** What the person already has. */
  access: OnboardingAccess[]
  /** OpenRouter fills in, paid by use, for what that access cannot do. */
  payByUse?: boolean
  /** Nobody can tell from outside whether a server's model sees images, so setup asks. */
  serverVision?: boolean
}

/**
 * A model a role could run on. Its ID is empty for an agent or a server, which say themselves what
 * runs; `profileId` is present on one the settings already hold.
 */
export type PlannedModel = Pick<AIModelProfile, 'name' | 'modelID' | 'capabilities'> & {
  providerID: AIProviderID
  profileId?: AIModelProfile['id']
}

/** What a role runs on: a model of its own, the design model, or nothing at all. */
export type PlannedRole = PlannedModel | 'design' | null

/** What each role runs on. Without a design model, the one set today stays. */
export type PlannedRoles = { design: PlannedModel | null } & Record<
  Exclude<SetupModelRole, 'design'>,
  PlannedRole
>

export type OnboardingPlan = PlannedRoles & {
  /** What has to be connected first, in the order the roles need it. */
  connections: OnboardingAccess[]
}

/** Where setup starts from. */
export interface OnboardingSituation {
  /** Only the desktop app can start an agent. */
  agentsAvailable: boolean
  /** The models set today; none on a fresh install, whose empty roles nobody chose. */
  current?: PlannedRoles | null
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
export function canFollowDesign(role: SetupModelRole, design: PlannedModel | null): boolean {
  if (!design || runsOnAgent(design)) return false
  return role === 'vision' ? seesImages(design) : true
}

/**
 * Finds each role a model. What is set today comes first, then what the person said they have,
 * then OpenRouter if they agreed to pay for it. A role setup did not ask about changes only when
 * it has to.
 */
export function planOnboarding(
  answers: OnboardingAnswers,
  { agentsAvailable, current }: OnboardingSituation
): OnboardingPlan {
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
    if (answers.payByUse) open.push(ONBOARDING_METERED_PROVIDER)
    return open.map((way) => startingModel(way, answers.serverVision)).find(suits) ?? null
  }

  function planDesign(): PlannedModel | null {
    const today = current?.design ?? null
    if (!answers.goals.includes('design') || stays(today)) return today
    return obtain(FOR_DESIGN, () => true)
  }
  const design = planDesign()

  function planVision(): PlannedRole {
    const set = current?.vision ?? null
    const today = ownModel(set)
    if (!answers.goals.includes('vision')) return set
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
    if (!current) return proposal
    const today = current[role]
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
export function uncoveredGoals(
  answers: OnboardingAnswers,
  situation: OnboardingSituation
): OnboardingGoal[] {
  const plan = planOnboarding({ ...answers, payByUse: false }, situation)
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
  role: SetupModelRole,
  plan: OnboardingPlan,
  configured: PlannedModel[] = []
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
