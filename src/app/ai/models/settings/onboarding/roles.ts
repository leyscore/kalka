import { computed, shallowRef, type ComputedRef } from 'vue'

import { SETUP_MODEL_ROLES, type SetupModelRole } from '@/app/ai/models/types'

import {
  planConnections,
  roleChoiceKey,
  roleOptions,
  type OnboardingPlan,
  type PlannedModel,
  type PlannedRole
} from './plan'

/**
 * The proposed plan, with the roles the person set differently. A choice is remembered by its
 * key, so one the menu no longer offers simply stops counting.
 */
export function useOnboardingRoles(
  recommended: ComputedRef<OnboardingPlan>,
  configured: PlannedModel[]
) {
  const picked = shallowRef<ReadonlyMap<SetupModelRole, string>>(new Map())
  const options = (role: SetupModelRole) => roleOptions(role, recommended.value, configured)

  function settled(role: SetupModelRole): PlannedRole {
    const key = picked.value.get(role)
    if (key !== undefined) {
      const choice = options(role).find((option) => roleChoiceKey(option) === key)
      if (choice !== undefined) return choice
    }
    return recommended.value[role]
  }

  const plan = computed<OnboardingPlan>(() => {
    const design = settled('design')
    const roles = {
      design: design === 'design' ? null : design,
      vision: settled('vision'),
      review: settled('review'),
      fast: settled('fast')
    }
    return { ...roles, connections: planConnections(roles) }
  })
  const isRecommended = computed(() =>
    SETUP_MODEL_ROLES.map((role) => [plan.value[role], recommended.value[role]]).every(
      ([chosen, proposed]) => roleChoiceKey(chosen) === roleChoiceKey(proposed)
    )
  )

  return {
    plan,
    options,
    isRecommended,
    choose(role: SetupModelRole, key: string): void {
      picked.value = new Map(picked.value).set(role, key)
    },
    useRecommended(): void {
      picked.value = new Map()
    }
  }
}
