<script setup lang="ts">
import { useResizeObserver } from '@vueuse/core'
import { groupBy } from 'es-toolkit'
import { computed, nextTick, ref, shallowRef, watch } from 'vue'

import { breakpointsOf, prototypeFlowMap, type FlowMapScreen } from '@kalka/scene-graph'
import { useCommonMessages, usePrototypeMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { linkScreensAndTell } from '@/app/prototype/auto-link'
import { flowMapDialog } from '@/app/prototype/flow-map'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { AppDialogBody, AppDialogHeader, AppDialogRoot } from '@/components/ui/dialog'
import Tip from '@/components/ui/overlay/Tip.vue'

import FlowMapArrows, { type FlowMapArrow } from './FlowMapArrows.vue'
import FlowMapScreenPreview from './FlowMapScreen.vue'

/**
 * The flow map: the page's screens in columns by how many clicks they are from the start, an
 * arrow for each way from one to another with the words clicked, and the screens nothing leads
 * to yet in a last column. A screen shows where it is on the canvas or presents from there.
 */
const store = useEditorStore()
const m = usePrototypeMessages()
const common = useCommonMessages()
const { open } = flowMapDialog

/** Card width in CSS pixels. */
const CARD_WIDTH = 184

const map = computed(() => {
  void store.state.sceneVersion
  return open.value ? prototypeFlowMap(store.graph, store.state.currentPageId) : null
})

/** Columns, left to right: the start, one click away, two, …, then the screens nothing reaches. */
const columns = computed(() => {
  const screens = map.value?.screens ?? []
  const byDepth = groupBy(screens, (screen) => String(screen.depth ?? 'none'))
  const depths = Object.keys(byDepth)
    .filter((key) => key !== 'none')
    .map(Number)
    .toSorted((a, b) => a - b)
  const result: { key: string; depth: number | null; screens: FlowMapScreen[] }[] = depths.map(
    (depth) => ({ key: String(depth), depth, screens: byDepth[depth] })
  )
  if (byDepth.none) result.push({ key: 'none', depth: null, screens: byDepth.none })
  return result
})

function columnLabel(depth: number | null): string {
  if (depth === null) return m.value.flowMapUnreached
  if (depth === 0) return m.value.flowMapStart
  return m.value.flowMapClicks(depth)
}

/** Sizes the screen comes in: desktop and its breakpoints' widths. */
function sizes(screen: FlowMapScreen): string {
  const widths = [screen.width, ...breakpointsOf(store.graph, screen.id).map((b) => b.width)]
  return widths.map((width) => `${Math.round(width)}`).join(' / ')
}

function outgoing(screenId: string) {
  return (map.value?.links ?? []).filter((link) => link.from === screenId)
}

function screenName(id: string): string {
  return map.value?.screens.find((screen) => screen.id === id)?.name ?? ''
}

function showOnCanvas(id: string) {
  open.value = false
  store.select([id])
  store.revealNodes([id])
}

function present(id: string) {
  open.value = false
  store.stopPlay()
  store.startPlay({ startId: id })
}

// Arrows, measured from the cards once they are laid out.
const content = ref<HTMLElement | null>(null)
const arrows = shallowRef<FlowMapArrow[]>([])
const area = shallowRef({ width: 0, height: 0 })

function measure() {
  const root = content.value
  if (!root || !map.value) {
    arrows.value = []
    return
  }
  const origin = root.getBoundingClientRect()
  // The dialog opens with a zoom, so screen rectangles are scaled while it
  // plays: measure in the content's own pixels.
  const scale = root.offsetWidth > 0 ? origin.width / root.offsetWidth : 1
  const box = (id: string) => {
    const card = root.querySelector(`[data-flow-screen="${CSS.escape(id)}"]`)
    if (!card) return null
    const rect = card.getBoundingClientRect()
    return {
      left: (rect.left - origin.left) / scale,
      right: (rect.right - origin.left) / scale,
      top: (rect.top - origin.top) / scale + 40,
      bottom: (rect.bottom - origin.top) / scale
    }
  }
  const seen = new Set<string>()
  const next: FlowMapArrow[] = []
  for (const link of map.value.links) {
    const key = `${link.from}>${link.to}`
    if (seen.has(key)) continue
    seen.add(key)
    const from = box(link.from)
    const to = box(link.to)
    if (!from || !to) continue
    // Only forward links get an arrow: links back to an earlier screen are
    // listed on the card, and loops over the columns would cross the map.
    if (to.left <= from.right) continue
    const bend = (to.left - from.right) / 2
    next.push({
      key,
      overlay: link.overlay,
      d: `M ${from.right} ${from.top} C ${from.right + bend} ${from.top}, ${to.left - bend} ${to.top}, ${to.left - 6} ${to.top}`
    })
  }
  arrows.value = next
  area.value = { width: root.scrollWidth, height: root.scrollHeight }
}

watch(
  map,
  async () => {
    await nextTick()
    measure()
  },
  { immediate: true }
)
useResizeObserver(content, measure)
</script>

<template>
  <AppDialogRoot v-model:open="open" size="xl">
    <AppDialogHeader
      :heading="m.flowMapHeading"
      :description="m.flowMapDescription"
      :close-label="common.close"
    />
    <AppDialogBody class="flex flex-col gap-3" data-test-id="flow-map">
      <p v-if="map && map.screens.length === 0" class="text-xs text-muted">{{ m.flowMapEmpty }}</p>
      <div
        v-else-if="map && map.links.length === 0"
        class="flex items-center justify-between gap-3 rounded-lg bg-panel-field px-3 py-2"
      >
        <span class="text-xs text-muted">{{ m.flowMapNoLinks }}</span>
        <AppButton
          size="xs"
          variant="soft"
          data-test-id="flow-map-link"
          @click="linkScreensAndTell(store)"
        >
          <icon-hugeicons-link-01 class="size-3" />
          {{ m.linkScreens }}
        </AppButton>
      </div>
      <div class="scrollbar-thin overflow-auto pb-2">
        <div ref="content" class="relative flex min-w-max gap-14 px-1 pt-1">
          <FlowMapArrows :arrows="arrows" :width="area.width" :height="area.height" />
          <section
            v-for="column in columns"
            :key="column.key"
            class="relative flex flex-col gap-4"
            :data-flow-column="column.key"
          >
            <h3 class="text-[11px] font-medium text-muted">{{ columnLabel(column.depth) }}</h3>
            <article
              v-for="screen in column.screens"
              :key="screen.id"
              :data-flow-screen="screen.id"
              class="group flex flex-col gap-2 rounded-xl border border-hairline bg-panel p-2 shadow-sm"
              :style="{ width: `${CARD_WIDTH + 16}px` }"
            >
              <div class="flex h-6 items-center gap-1">
                <span
                  v-if="screen.id === map?.startId"
                  class="flex h-5 items-center gap-1 rounded bg-accent/15 px-1.5 text-[10px] font-medium text-primary"
                >
                  <icon-hugeicons-play class="size-3" />
                  {{ m.flowMapStart }}
                </span>
                <span class="min-w-0 flex-1 truncate text-xs font-medium text-surface">
                  {{ screen.name }}
                </span>
                <IconButton
                  :label="m.flowMapShow"
                  data-test-id="flow-map-show"
                  @click="showOnCanvas(screen.id)"
                >
                  <icon-hugeicons-view class="size-3.5" />
                </IconButton>
                <IconButton
                  :label="m.flowMapPresent"
                  data-test-id="flow-map-present"
                  @click="present(screen.id)"
                >
                  <icon-hugeicons-play-circle class="size-3.5" />
                </IconButton>
              </div>
              <button
                type="button"
                class="cursor-pointer rounded-md border-0 bg-transparent p-0"
                :aria-label="m.flowMapShow"
                @click="showOnCanvas(screen.id)"
              >
                <FlowMapScreenPreview :screen-id="screen.id" :width="CARD_WIDTH" />
              </button>
              <span class="text-[10px] text-muted tabular-nums">{{ sizes(screen) }} px</span>
              <ul
                v-if="outgoing(screen.id).length > 0"
                class="m-0 flex list-none flex-col gap-1 p-0"
              >
                <li
                  v-for="link in outgoing(screen.id)"
                  :key="link.sourceId"
                  class="flex items-center gap-1 text-[11px] text-label"
                >
                  <span class="min-w-0 truncate rounded bg-panel-field px-1.5 py-0.5">{{
                    link.label
                  }}</span>
                  <icon-hugeicons-arrow-right-01 class="size-3 shrink-0 text-muted" />
                  <span class="min-w-0 flex-1 truncate">{{ screenName(link.to) }}</span>
                  <Tip v-if="link.overlay" :label="m.flowMapOverlay">
                    <icon-hugeicons-layers-01 class="size-3 shrink-0 text-muted" />
                  </Tip>
                </li>
              </ul>
            </article>
          </section>
        </div>
      </div>
    </AppDialogBody>
  </AppDialogRoot>
</template>
