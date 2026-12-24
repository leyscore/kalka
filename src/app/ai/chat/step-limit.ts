import * as v from 'valibot'

/** How many steps a reply may take before the agent has to stop. */
export const AGENT_STEPS = { fewest: 1, usual: 50, most: 1000 }
export const DEFAULT_AGENT_STEPS = AGENT_STEPS.usual

export const agentStepLimitSchema = v.pipe(
  v.number(),
  v.integer(),
  v.minValue(AGENT_STEPS.fewest),
  v.maxValue(AGENT_STEPS.most)
)

const StepLimitOrDefault = v.fallback(agentStepLimitSchema, DEFAULT_AGENT_STEPS)

/** A saved or typed limit, or the default when it is not one. */
export function resolveAgentStepLimit(value: unknown): number {
  return v.parse(StepLimitOrDefault, value)
}
