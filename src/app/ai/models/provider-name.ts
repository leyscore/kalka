import { ACP_AGENTS, HARNESS_PROVIDER_ID } from '@kalka/core/constants'

import { isACPProviderID, providerDefinition } from '@/app/ai/models/provider'

/** Covers all three kinds of connection: API providers, coding agents and Pi. */
export function modelProviderName(providerID: string): string {
  if (providerID === HARNESS_PROVIDER_ID) return 'Pi'
  const known = isACPProviderID(providerID)
    ? ACP_AGENTS.find(({ id }) => providerID === `acp:${id}`)
    : providerDefinition(providerID)
  return known?.name ?? providerID
}
