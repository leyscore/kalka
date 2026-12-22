import type { Ref } from 'vue'

import { AgentSetupError, type AgentSetupProblem } from '@/app/ai/agents/readiness'
import { VisionModelUnavailableError } from '@/app/ai/attachment/image/analyze'

export interface SubmissionMessages {
  openSettings: string
  requestFailed: string
  visionUnavailable: string
  runSetup: string
  agentSetup: Record<AgentSetupProblem, string>
}

interface ErrorAction {
  label: string
  run: () => void
}

export interface SubmissionErrorOptions {
  messages: Ref<SubmissionMessages>
  reportError: (message: string, action?: ErrorAction) => void
  openModelSettings: () => void
  openSetup: () => void
}

/** What to tell someone whose message was not sent, and the button that fixes it, if any. */
function explain(options: SubmissionErrorOptions, error: unknown): [string, ErrorAction?] {
  const text = options.messages.value
  if (error instanceof AgentSetupError) {
    return [text.agentSetup[error.problem], { label: text.runSetup, run: options.openSetup }]
  }
  if (error instanceof VisionModelUnavailableError) {
    const settings = { label: text.openSettings, run: options.openModelSettings }
    return [text.visionUnavailable, settings]
  }
  return [text.requestFailed]
}

/** Explains why a message could not be sent, with the fix when there is one. */
export function reportSubmissionError(options: SubmissionErrorOptions, error: unknown): void {
  console.error('Chat error:', error)
  options.reportError(...explain(options, error))
}
