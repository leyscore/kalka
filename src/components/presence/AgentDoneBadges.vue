<script setup lang="ts">
import { isEqual } from 'es-toolkit'
import { computed } from 'vue'

import { documentFrameReviews } from '@kalka/scene-graph'
import { colorToCSS } from '@kalka/scene-graph/color'
import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { focusNodes } from '@/app/editor/selection/focus'
import { finishedWork } from '@/app/presence/finished'
import AgentCreature from '@/components/chat/AgentCreature.vue'
import { agentDoneTheme } from '@/theme/presence/done'

/**
 * An outline around, and a "Fern finished" tag above the top-right corner of each screen an agent finished and the person has not
 * looked at yet, in the agent's color. Clicking it selects the screen, which counts
 * as looking at it. A screen with a dev status keeps that badge instead.
 */
const { view } = defineProps<{
  view: { panX: number; panY: number; zoom: number; currentPageId: string }
}>()

const store = useEditorStore()
const { ai } = useI18n()
const ui = agentDoneTheme()
const work = finishedWork(store)

interface Badge {
  id: string
  agent: string
  color: string
  left: number
  right: number
  top: number
  height: number
}

/** Kept while unchanged, so an edit elsewhere in the scene does not re-render the badges. */
const badges = computed<Badge[]>((previous) => {
  void store.state.sceneVersion
  const { panX, panY, zoom, currentPageId } = view
  const reviewed = new Set(documentFrameReviews(store.graph).map((review) => review.nodeId))
  const next = work.value
    .filter((entry) => entry.pageId === currentPageId)
    .flatMap((entry) =>
      entry.nodeIds.flatMap((id) => {
        const node = store.graph.getNode(id)
        if (!node?.visible || reviewed.has(id)) return []
        const origin = store.graph.getAbsolutePosition(id)
        return [
          {
            id,
            agent: entry.agentName,
            color: colorToCSS(entry.color),
            left: origin.x * zoom + panX,
            right: (origin.x + node.width) * zoom + panX,
            top: origin.y * zoom + panY,
            height: node.height * zoom
          }
        ]
      })
    )
  return previous && isEqual(previous, next) ? previous : next
})
</script>

<template>
  <div class="pointer-events-none absolute inset-0 overflow-hidden">
    <span
      v-for="{ color, height, id, left, right, top } in badges"
      :key="`outline-${id}`"
      aria-hidden="true"
      :class="ui.outline()"
      data-slot="agent-done-outline"
      :style="{
        left: `${left}px`,
        top: `${top}px`,
        width: `${right - left}px`,
        height: `${height}px`,
        '--agent': color
      }"
    />
    <button
      v-for="badge in badges"
      :key="badge.id"
      type="button"
      :class="ui.badge()"
      data-slot="agent-done-badge"
      :aria-label="ai.agentDoneOpen({ agent: badge.agent })"
      :style="{ left: `${badge.right}px`, top: `${badge.top}px`, '--agent': badge.color }"
      @click="focusNodes(store, [badge.id])"
    >
      <AgentCreature :seed="badge.agent" :class="ui.icon()" />
      <span>{{ ai.inboxFinished({ agent: badge.agent }) }}</span>
    </button>
  </div>
</template>
