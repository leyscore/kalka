import { computed, onScopeDispose, readonly, ref, shallowRef } from 'vue'

import type { ProjectPageInput } from '@kalka/scene-graph'

import { canAskWriter } from '@/app/ai/writer'
import { canPlanFrom, suggestPages, type PlanSource } from '@/app/project/plan/suggest'

/** A coding agent takes up to half a minute to start before it reads the question. */
const PATIENCE_MS = 120_000

/** Asks the person's model or agent for the pages of a brief, one request at a time. */
export function usePageSuggestion(
  source: () => PlanSource,
  receive: (pages: ProjectPageInput[]) => void
) {
  const available = canAskWriter()
  const failure = ref('')
  const running = shallowRef<AbortController | null>(null)
  onScopeDispose(() => running.value?.abort())

  async function suggest(): Promise<void> {
    if (running.value) return
    const run = new AbortController()
    running.value = run
    failure.value = ''
    try {
      const signal = AbortSignal.any([run.signal, AbortSignal.timeout(PATIENCE_MS)])
      const pages = await suggestPages(source(), signal)
      if (!run.signal.aborted) receive(pages)
    } catch (error) {
      if (!run.signal.aborted)
        failure.value = error instanceof Error ? error.message : String(error)
    } finally {
      running.value = null
    }
  }

  return {
    available,
    /** A brief says enough to work from. */
    ready: computed(() => canPlanFrom(source())),
    asking: computed(() => running.value !== null),
    failure: readonly(failure),
    suggest
  }
}
