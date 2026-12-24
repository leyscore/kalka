import { computed, readonly, ref, watch } from 'vue'

import { configurableAITools } from '@/app/ai/tools/catalog'
import { aiToolOverrides, disabledAITools } from '@/app/ai/tools/preferences'
import { configurableMCPTools, disabledMCPTools } from '@/app/automation/mcp/preferences'
import { ensureMCPRuntime, refreshMCPRuntime } from '@/app/automation/mcp/runtime'
import { openSettings } from '@/app/settings/open'

import type { ToolAccessTarget } from '../types'

/** Whose tools the page shows: Kalka's own agent, or the apps that connect to Kalka. */
const target = ref<ToolAccessTarget>('ai')
export const toolAccessTarget = readonly(target)

const lists = {
  ai: {
    tools: () => configurableAITools,
    disabled: disabledAITools,
    // Some of the agent's tools start switched off, so its defaults are not "everything on".
    reset: () => (aiToolOverrides.value = {})
  },
  mcp: {
    tools: () => configurableMCPTools.value,
    disabled: disabledMCPTools,
    reset: () => (disabledMCPTools.value = [])
  }
}

export function openToolAccessSettings(whose: ToolAccessTarget): void {
  target.value = whose
  openSettings('tools')
}

export function useToolAccessSettings() {
  const list = computed(() => lists[target.value])

  // The local server is the one that knows its tools, so it has to be running to list them.
  watch(
    target,
    async (whose) => {
      if (whose !== 'mcp') return
      await ensureMCPRuntime()
      await refreshMCPRuntime()
    },
    { immediate: true }
  )

  return {
    target,
    tools: computed(() => list.value.tools()),
    disabled: computed({
      get: () => list.value.disabled.value,
      set(names: string[]) {
        list.value.disabled.value = names
      }
    }),
    selectTarget(whose: string): void {
      if (whose === 'ai' || whose === 'mcp') target.value = whose
    },
    reset(): void {
      list.value.reset()
    }
  }
}
