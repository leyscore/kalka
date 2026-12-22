import { countBy } from 'es-toolkit/array'
import { sum } from 'es-toolkit/math'

import type { DiagnosticEvent } from '@/app/diagnostics/types'

export type UsageSummary = ReturnType<typeof summarizeUsage>
export type UsageModelSummary = UsageSummary['models'][number]

/** The total of a count the steps report; null when none does, which is not the same as zero. */
function total(steps: readonly DiagnosticEvent[], count: string): number | null {
  const reported = steps.map(({ attributes }) => attributes[count])
  const numbers = reported.filter((value) => typeof value === 'number')
  return numbers.length > 0 ? sum(numbers) : null
}

/** How many steps each model took, the busiest first. */
function modelsOf(steps: readonly DiagnosticEvent[]) {
  const models = new Map<string, { provider: string; model: string; requests: number }>()
  for (const { attributes } of steps) {
    const provider = String(attributes.provider ?? 'unknown')
    const model = String(attributes.model ?? 'unknown')
    const id = JSON.stringify([provider, model])
    const { requests } = models.get(id) ?? { requests: 0 }
    models.set(id, { provider, model, requests: requests + 1 })
  }
  return [...models.values()].toSorted((a, b) => b.requests - a.requests)
}

/** What the recorded conversations asked of the models, and what it took. */
export function summarizeUsage(events: DiagnosticEvent[]) {
  const steps = events.filter(({ name }) => name === 'model.step.completed')
  const outcomes = countBy(events, ({ name }) => name)
  const completedRequests = outcomes['chat.completed'] ?? 0
  const failedRequests = outcomes['chat.failed'] ?? 0
  return {
    requests: completedRequests + failedRequests,
    completedRequests,
    failedRequests,
    models: modelsOf(steps),
    inputTokens: total(steps, 'inputTokens'),
    outputTokens: total(steps, 'outputTokens'),
    cacheReadTokens: total(steps, 'cacheReadTokens'),
    cacheWriteTokens: total(steps, 'cacheWriteTokens'),
    /** Steps whose provider said nothing of its cache, which the totals leave out. */
    unavailableCacheTelemetry: steps.filter(
      ({ attributes: { cacheReadTokens, cacheWriteTokens } }) =>
        cacheReadTokens === null && cacheWriteTokens === null
    ).length
  }
}
