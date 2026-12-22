import type { useAIMessages } from '@kalka/vue'

import { isACPProviderID } from '@/app/ai/models/provider'
import type { ThinkingLevel } from '@/app/ai/models/types'

type AIMessages = ReturnType<typeof useAIMessages>['value']

/** What each level is called, from the least thinking to the most. */
export function thinkingLevelNames(messages: AIMessages): Record<ThinkingLevel, string> {
  return {
    default: messages.thinkingDefault,
    off: messages.thinkingOff,
    minimal: messages.thinkingMinimal,
    low: messages.thinkingLow,
    medium: messages.thinkingMedium,
    high: messages.thinkingHigh,
    xhigh: messages.thinkingExtraHigh
  }
}

/** ACP agents choose their own reasoning; API models and Pi accept a level. */
export function supportsThinkingLevel(providerID: string): boolean {
  return !isACPProviderID(providerID)
}
