import type { AIModelSettings } from '@/app/ai/models/types'

import { isUnconfiguredModelSettings } from './apply'
import { NOTHING_CONFIGURED, type CurrentOnboardingModels, type PlannedModel } from './plan'

/** The models set today, by role, so that setup builds on them instead of starting over. */
export function currentOnboardingModels(settings: AIModelSettings): CurrentOnboardingModels {
  if (isUnconfiguredModelSettings(settings)) return NOTHING_CONFIGURED

  function modelOf(id: string | null): PlannedModel | null {
    const profile = settings.models.find((model) => model.id === id)
    const source = settings.connections.find((entry) => entry.id === profile?.connectionId)
    if (!profile || !source) return null
    const { id: profileId, name, capabilities, customModelID, modelID } = profile
    return {
      profileId,
      providerID: source.providerID,
      modelID: customModelID || modelID,
      name,
      capabilities: [...capabilities]
    }
  }

  const { design, ...others } = settings.assignments
  const roleOf = (role: keyof typeof others) =>
    others[role] === 'design' ? 'design' : modelOf(others[role])
  return {
    configured: true,
    design: modelOf(design),
    vision: roleOf('vision'),
    review: roleOf('review'),
    fast: roleOf('fast')
  }
}
