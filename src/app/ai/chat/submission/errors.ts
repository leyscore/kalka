import { AgentSetupError, type AgentSetupProblem } from '@/app/ai/agents/readiness'
import { VisionModelUnavailableError } from '@/app/ai/attachment/image/analyze'

/** Why a message was not sent: an agent to set up, no model to read its images, or the rest. */
export type SubmissionProblem = AgentSetupProblem | 'no-vision-model' | 'request-failed'

export function submissionProblem(error: unknown): SubmissionProblem {
  if (error instanceof AgentSetupError) return error.problem
  return error instanceof VisionModelUnavailableError ? 'no-vision-model' : 'request-failed'
}
