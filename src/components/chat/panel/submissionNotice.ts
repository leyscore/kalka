import type { useAIMessages } from '@kalka/vue'

import type { SubmissionProblem } from '@/app/ai/chat/submission/errors'

type AIMessages = ReturnType<typeof useAIMessages>['value']

/** Where a problem is fixed. */
interface Remedies {
  openSettings: () => void
  openSetup: () => void
}

/** What to tell someone whose message was not sent, and the button that fixes it, if any. */
export function submissionNotice(
  problem: SubmissionProblem,
  t: AIMessages,
  { openSettings, openSetup }: Remedies
): { text: string; action?: { label: string; run: () => void } } {
  if (problem === 'request-failed') return { text: t.chatRequestFailed }
  if (problem === 'no-vision-model') {
    const action = { label: t.openProviderSettingsAction, run: openSettings }
    return { text: t.visionModelUnavailable, action }
  }
  const missing = {
    'companion-missing': t.chatPiCompanionMissing,
    'companion-outdated': t.chatPiCompanionOutdated,
    'mcp-outdated': t.chatMCPOutdated,
    'pi-model': t.chatPiModel,
    'pi-sign-in': t.chatPiSignIn
  }
  return { text: missing[problem], action: { label: t.aiSetupRun, run: openSetup } }
}
