import { computed } from 'vue'

import { useAgentsMessages } from '@kalka/vue'

import type { AutomaticAgent } from '@/app/automatic-agents/settings'

/** Agents to start from, in the person's language; until there is one, their faces show the idea. */
export function useExampleAgents() {
  const t = useAgentsMessages()
  return computed<Omit<AutomaticAgent, 'id'>[]>(() => [
    {
      name: t.value.presetReviewer,
      task: t.value.presetReviewerTask,
      when: 'ready',
      access: 'look'
    },
    {
      name: t.value.presetTranslator,
      task: t.value.presetTranslatorTask,
      when: 'ready',
      access: 'draw'
    },
    { name: t.value.presetResizer, task: t.value.presetResizerTask, when: 'ready', access: 'draw' },
    { name: t.value.presetKeeper, task: t.value.presetKeeperTask, when: 'request', access: 'look' }
  ])
}
