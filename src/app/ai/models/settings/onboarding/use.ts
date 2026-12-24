import { computed, reactive, ref, shallowRef, watch } from 'vue'

import { IS_TAURI } from '@kalka/core/constants'

import { useAgentSetup } from '@/app/ai/agents/setup'
import { refreshAIProviderStatus } from '@/app/ai/chat/storage'
import {
  aiModelSettings,
  modelSettingsSnapshot,
  replaceAIModelSettings,
  setModelConnectionAPIKey
} from '@/app/ai/models'
import type { SettingsSaveResult } from '@/app/settings/save-result'

import { applyOnboardingPlan } from './apply'
import { existingOnboardingConnection, useOnboardingConnections } from './connections'
import { currentOnboardingModels } from './current'
import {
  isOnboardingAccess,
  namedModels,
  ONBOARDING_GOALS,
  planOnboarding,
  uncoveredGoals,
  type OnboardingAccess,
  type OnboardingAnswers,
  type OnboardingGoal,
  type PlannedModel
} from './plan'
import { useOnboardingRoles } from './roles'
import { useOnboardingSignIn } from './sign-in'
import { onboardingWay } from './way'

export const AI_SETUP_STEPS = ['goals', 'access', 'connect', 'review'] as const
export type AISetupStep = (typeof AI_SETUP_STEPS)[number]

/** The answers that describe the settings as they are, for setup to change rather than replace. */
function answersFromSettings(): OnboardingAnswers {
  const { connections, assignments } = aiModelSettings.value
  const reached = new Set(connections.map(({ providerID }) => providerID))
  return {
    goals: assignments.vision ? [...ONBOARDING_GOALS] : ['design'],
    access: [...reached]
      .filter(isOnboardingAccess)
      .filter((providerID) => existingOnboardingConnection(providerID) !== null)
  }
}

interface AIOnboardingOptions {
  /** Only the desktop app can start an agent. */
  agentsAvailable?: boolean
}

/** Setting up AI: a few questions, the plan they lead to, what it connects to, and saving it. */
export function useAIOnboarding({ agentsAvailable = IS_TAURI }: AIOnboardingOptions = {}) {
  const answers = reactive(answersFromSettings())
  const current = currentOnboardingModels(aiModelSettings.value)
  const known = { agentsAvailable, current }
  const recommended = computed(() => planOnboarding(answers, known))
  const gaps = computed(() => uncoveredGoals(answers, known))
  const hasDesign = computed(() => Boolean(recommended.value.design ?? current?.design))
  const roles = useOnboardingRoles(recommended, current ? namedModels(current) : [])
  const { plan } = roles

  function plannedModel(providerID: OnboardingAccess): PlannedModel | null {
    return namedModels(recommended.value).find((model) => model.providerID === providerID) ?? null
  }
  const connections = useOnboardingConnections({ plannedModel })
  const signIn = useOnboardingSignIn(connections)
  const agents = useAgentSetup()

  const way = (id: OnboardingAccess) => onboardingWay(id, { ...connections, ...signIn, ...agents })

  const step = ref<AISetupStep>('goals')
  /** Agents come and go outside Kalka, so they are looked for on every visit to that step. */
  watch(step, (entered) => {
    if (entered === 'connect') void agents.refreshAgents()
  })
  const canContinue = computed(() => {
    switch (step.value) {
      case 'goals':
        return answers.goals.length > 0
      case 'connect':
        return hasDesign.value && recommended.value.connections.every(connections.ready)
      default:
        return true
    }
  })

  /** Moves along the steps, and tells whether there was one to go to. */
  function move(by: 1 | -1): boolean {
    const target = AI_SETUP_STEPS.at(Math.max(AI_SETUP_STEPS.indexOf(step.value) + by, 0))
    if (!target || target === step.value) return false
    step.value = target
    return true
  }

  function setGoal(goal: OnboardingGoal, wanted: boolean): void {
    const goals = new Set(answers.goals)
    if (wanted) goals.add(goal)
    else goals.delete(goal)
    // Always listed in the same order, whichever was ticked first.
    answers.goals = ONBOARDING_GOALS.filter((candidate) => goals.has(candidate))
  }

  const saving = shallowRef<Promise<SettingsSaveResult> | null>(null)
  const saveResult = ref<SettingsSaveResult | null>(null)

  /** Saves the models, then their keys. Without its key a model is there, but does not work yet. */
  async function save(keepRoles: boolean): Promise<SettingsSaveResult> {
    // Closing setup forgets the keys, so they are taken down before anything has to be waited for.
    const typed = plan.value.connections.map((way) => {
      const { apiKey, customBaseURL, customModelID } = connections.connection(way)
      return { way, key: apiKey.trim(), server: { customBaseURL, customModelID } }
    })
    const servers = Object.fromEntries(typed.map(({ way, server }) => [way, server]))

    let modelsSaved = false
    try {
      const current = modelSettingsSnapshot()
      const planned = applyOnboardingPlan(current, plan.value, servers)
      const { settings } = planned
      replaceAIModelSettings(
        keepRoles ? { ...settings, assignments: current.assignments } : settings
      )
      modelsSaved = true
      for (const { way, key } of typed) {
        const id = planned.connectionIds[way]
        if (!id || !key) continue
        await setModelConnectionAPIKey(id, key)
        connections.connection(way).apiKey = ''
        connections.markKeySaved(id)
      }
      await refreshAIProviderStatus()
      return 'saved'
    } catch {
      return modelsSaved ? 'partial' : 'failed'
    }
  }

  /** `keepRoles` adds the models and leaves who does what as it is. */
  async function apply({ keepRoles = false } = {}): Promise<SettingsSaveResult> {
    if (saving.value) return 'failed'
    saveResult.value = null
    saving.value = save(keepRoles)
    saveResult.value = await saving.value
    saving.value = null
    return saveResult.value
  }

  return {
    ...connections,
    ...signIn,
    ...agents,
    /** The ways to connect, one for each that the plan needs. */
    ways: computed(() => recommended.value.connections.map(way)),
    way,
    agentsAvailable,
    answers,
    recommended,
    gaps,
    hasDesign,
    plan,
    roles,
    step,
    canContinue,
    setGoal,
    next: () => canContinue.value && move(1),
    /** False on the first step, from which going back leaves setup. */
    back: () => move(-1),
    busy: computed(() => saving.value !== null),
    saveResult,
    apply
  }
}
