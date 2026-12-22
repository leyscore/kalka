import { AI_PROVIDERS } from '@kalka/core/constants'

const provider = (id: string) => AI_PROVIDERS.find((offered) => offered.id === id)

/** The model that a provider starts with, read from the catalog so that its updates are followed. */
export const defaultModel = (providerID: string): string => provider(providerID)?.defaultModel ?? ''

/** Whether a provider's model is tagged as fast and can call tools. */
export const isFastToolModel = (providerID: string, modelID: string): boolean =>
  provider(providerID)?.models.some(
    ({ id, tag, capabilities = [] }) =>
      id === modelID && tag === 'Fast' && capabilities.includes('tools')
  ) ?? false
