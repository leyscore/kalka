import { tryOnScopeDispose } from '@vueuse/core'
import { onMounted, shallowRef } from 'vue'

import { diagnostics } from '@/app/diagnostics'
import { isUsageEnabled } from '@/app/diagnostics/settings'
import { useLatest } from '@/app/settings/latest'
import { summarizeUsage } from '@/app/usage'

/** What AI has used, counted again with every event. Turning the count off empties it. */
export function useUsageSettings() {
  const summary = shallowRef(summarizeUsage([]))
  const { begin, supersede } = useLatest()

  async function count(): Promise<void> {
    const wanted = begin()
    const events = await diagnostics.list()
    if (wanted() && isUsageEnabled()) summary.value = summarizeUsage(events)
  }

  onMounted(() => {
    if (isUsageEnabled()) void count()
  })
  tryOnScopeDispose(
    diagnostics.subscribe(() => {
      if (isUsageEnabled()) {
        void count()
        return
      }
      supersede()
      summary.value = summarizeUsage([])
    })
  )
  return { summary }
}
