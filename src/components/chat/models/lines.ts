import { compact } from 'es-toolkit/array'

import { AI_PROVIDERS } from '@kalka/core/constants'

import { modelConnection, type AIModelProfile } from '@/app/ai/models'

/** One line of a menu of models. */
export interface ModelLine {
  key: string
  /** Who runs it; the lines without one come under no heading. */
  group?: string
  name: string
  about?: string
  /** Whose mark it wears; none for a choice that is not a model, such as None. */
  provider?: string
  /** How much it reads at once, when the agent says. */
  context?: string
  sees?: boolean
}

/** The model a profile runs on and who provides it, by the names the catalog gives them. */
function source(profile: AIModelProfile, providerID: string): string {
  const provider = AI_PROVIDERS.find(({ id }) => id === providerID)
  const model = profile.customModelID || profile.modelID
  const known = provider?.models.find(({ id }) => id === model)
  return compact([known?.name || model, provider?.name ?? providerID]).join(', ')
}

/** A model that was set up, as a line. */
export function modelLine(profile: AIModelProfile, group: string) {
  const provider = modelConnection(profile.connectionId)?.providerID ?? ''
  return {
    key: profile.id as string,
    group,
    name: profile.name,
    about: source(profile, provider),
    provider: provider as string,
    sees: profile.capabilities.includes('vision')
  } satisfies ModelLine
}
