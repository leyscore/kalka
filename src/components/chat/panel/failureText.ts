import type { useAIMessages } from '@kalka/vue'

import type { AIChatFailureReason } from '@/app/ai/chat/failure'

/** Why a reply failed, in words that say what to do about it. */
export function failureText(
  t: ReturnType<typeof useAIMessages>['value'],
  reason: AIChatFailureReason,
  agent: string
): string {
  const reasons: Record<AIChatFailureReason, string> = {
    'agent-exited': t.chatAgentExited({ agent }),
    authentication: t.chatAuthenticationFailed,
    forbidden: t.chatForbidden,
    'insufficient-credit': t.chatInsufficientCredit,
    'model-not-found': t.chatModelNotFound,
    network: t.chatNetworkFailed,
    'output-limit': t.chatOutputLimit,
    'rate-limit': t.chatRateLimited,
    'request-failed': t.chatRequestFailed
  }
  return reasons[reason]
}
