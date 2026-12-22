import { computed } from 'vue'

import { colorToCSS } from '@kalka/scene-graph/color'

import { leadAgentName } from '@/app/ai/tools/run'
import type { EditorStore } from '@/app/editor/active-store'
import { namedAgentColor } from '@/app/presence/registry'

/** The creature the sky shows for this conversation, so the agent looks the same in both places. */
export function useLeadAgent(store: EditorStore) {
  return computed(() => {
    const name = leadAgentName(store)
    return { seed: name, color: colorToCSS(namedAgentColor(store, name)) }
  })
}
