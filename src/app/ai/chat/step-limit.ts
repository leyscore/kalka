import * as v from 'valibot'

export const AGENT_STEP_LIMIT_MIN = 1
export const AGENT_STEP_LIMIT_MAX = 1000
export const DEFAULT_AGENT_STEPS = 50

/** How many steps a reply may take before the agent has to stop. */
export const agentStepLimitSchema = v.pipe(
  v.number(),
  v.integer(),
  v.minValue(AGENT_STEP_LIMIT_MIN),
  v.maxValue(AGENT_STEP_LIMIT_MAX)
)

const StepLimitOrDefault = v.fallback(agentStepLimitSchema, DEFAULT_AGENT_STEPS)

/** A saved or typed limit, or the default when it is not one. */
export function resolveAgentStepLimit(value: unknown): number {
  return v.parse(StepLimitOrDefault, value)
}
