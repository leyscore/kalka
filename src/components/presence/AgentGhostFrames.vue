<script setup lang="ts">
import { computed, watch } from 'vue'

import type { Rect } from '@kalka/scene-graph/primitives'

import { currentQuestions } from '@/app/ai/questions/queue'
import { useEditorStore } from '@/app/editor/active-store'
import { agentHasWritten } from '@/app/presence/activity'
import { flyToPlace } from '@/app/presence/fly-to-work'
import { planGhosts, planHeight, type PlanGhost } from '@/app/presence/plan'
import { presenceOf } from '@/app/presence/registry'
import type { AgentPresence } from '@/app/presence/types'
import { agentGhostTheme } from '@/theme/presence/ghost'

/**
 * Where an agent's work will land, before it exists: plain dashed outlines beside the page's
 * designs, with the agent's name and what it says it is doing, from the moment it says what it
 * builds until it writes its first layer. Not while it reads the document or waits on the
 * person's answers. An agent that announced its sections with `plan_sections` shows them stacked;
 * one that announced nothing gets one outline the size of a page, never a made-up structure.
 * Nothing animates, and nothing is drawn under a page the agent writes into: the page arriving
 * is the sign of progress. Display only.
 */
const { view } = defineProps<{
  view: { panX: number; panY: number; zoom: number; currentPageId: string }
}>()

const store = useEditorStore()

/** A new page's usual size and the gap to the designs beside it. */
const GHOST = { width: 1440, height: 900, gap: 80 }

const spot = computed(() => {
  void store.state.sceneVersion
  const page = store.graph.getNode(view.currentPageId)
  let right = Number.NEGATIVE_INFINITY
  let top = Number.POSITIVE_INFINITY
  for (const id of page?.childIds ?? []) {
    const node = store.graph.getNode(id)
    if (!node?.visible) continue
    right = Math.max(right, node.x + node.width)
    top = Math.min(top, node.y)
  }
  // An empty page's first design starts at its origin.
  return Number.isFinite(top) ? { x: right + GHOST.gap, y: top } : { x: 0, y: 0 }
})

const ui = agentGhostTheme()

/** Agents generating on this page: at work, and not waiting on the person's answers. */
const generating = computed(() =>
  currentQuestions.value
    ? []
    : presenceOf(store).agents.value.filter(
        (agent) =>
          agent.status !== 'idle' && (agent.pageId ?? view.currentPageId) === view.currentPageId
      )
)

/** Those with nothing on the page yet: their work gets a place of its own beside the designs. */
const waiting = computed(() =>
  generating.value.filter(
    (agent) =>
      // Generating starts once it says what it builds, after the person has answered.
      (!!agent.note || !!agent.plan?.length) &&
      !agent.cursor &&
      !(agent.working?.length ?? 0) &&
      // Once it has written, its work is where it wrote, not in a frame of its own.
      !agentHasWritten(store, agent.id)
  )
)

/** Where the nth waiting agent's page will be. */
function startOf(agent: AgentPresence): Rect {
  const index = Math.max(0, waiting.value.indexOf(agent))
  return {
    x: spot.value.x + index * (GHOST.width + GHOST.gap),
    y: spot.value.y,
    width: GHOST.width,
    height: Math.max(planHeight(agent), GHOST.height)
  }
}

/**
 * Where each waiting agent's page will be: the sections it announced, or one outline the size of
 * a page. Nothing is drawn under a page once the agent writes into it, and nothing animates:
 * the page arriving is the sign of progress.
 */
const sections = computed<PlanGhost[]>(() =>
  waiting.value.flatMap((agent) => planGhosts(agent, startOf(agent)))
)

/** The name over a page that is only outlines so far. */
const badges = computed(() =>
  waiting.value.map((agent) => {
    const start = startOf(agent)
    return { id: agent.id, name: agent.name, note: agent.note ?? '', start }
  })
)

const layerStyle = computed(() => {
  const { panX, panY, zoom } = view
  return {
    transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
    '--ghost-scale': String(1 / zoom)
  }
})

/** Labels need room: a section a few pixels tall on screen shows its outline only. */
const LABEL_MIN_HEIGHT = 36

function rectStyle(rect: Rect) {
  return {
    left: `${rect.x}px`,
    top: `${rect.y}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`
  }
}

// The view goes to the outlines when a request waits on them, so the person watches the page arrive.
watch(
  () => waiting.value.at(0)?.id,
  (id) => {
    const first = waiting.value.at(0)
    if (id && first) flyToPlace(store, startOf(first))
  }
)
</script>

<template>
  <div class="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
    <div :class="ui.layer()" :style="layerStyle">
      <TransitionGroup :enter-from-class="ui.enter()" :leave-to-class="ui.leave()">
        <div
          v-for="section in sections"
          :key="section.key"
          :class="ui.section()"
          data-slot="agent-ghost-section"
          :data-agent="section.agentId"
          :data-index="section.index"
          :style="rectStyle(section)"
        >
          <span
            v-if="section.name && section.height * view.zoom >= LABEL_MIN_HEIGHT"
            :class="ui.label()"
          >
            {{ section.name }}
          </span>
        </div>
      </TransitionGroup>
      <span
        v-for="badge in badges"
        :key="badge.id"
        :class="ui.badge()"
        data-slot="agent-ghost-badge"
        :style="{
          right: `${-(badge.start.x + badge.start.width)}px`,
          bottom: `${-badge.start.y}px`,
          marginBottom: `calc(6px * var(--ghost-scale))`
        }"
      >
        <span :class="ui.badgeName()">{{ badge.name }}</span>
        <span>{{ badge.note }}</span>
      </span>
    </div>
  </div>
</template>
