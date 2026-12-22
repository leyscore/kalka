<script setup lang="ts">
import { useResizeObserver } from '@vueuse/core'
import { groupBy } from 'es-toolkit'
import { computed, shallowRef, useTemplateRef, watch } from 'vue'

import { breakpointsOf, prototypeFlowMap, type FlowMapScreen } from '@kalka/scene-graph'
import { useCommonMessages, usePrototypeMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { linkScreensAndTell } from '@/app/prototype/auto-link'
import {
  flowMapArrows,
  flowMapColumns,
  flowMapDialog,
  type FlowMapAnchor,
  type FlowMapArrow
} from '@/app/prototype/flow-map'
import AppButton from '@/components/ui/button/AppButton.vue'
import { AppDialogBody, AppDialogHeader, AppDialogRoot } from '@/components/ui/dialog'
import { flowMap } from '@/theme/prototype/flow-map'

import FlowMapArrows from './FlowMapArrows.vue'
import FlowMapCard from './FlowMapCard.vue'

/**
 * The flow map: the page's screens in columns by how many clicks they are from the start, an
 * arrow for each way from one to another with the words clicked, and the screens nothing leads
 * to yet in a last column. A screen shows where it is on the canvas or presents from there.
 */
const store = useEditorStore()
const m = usePrototypeMessages()
const common = useCommonMessages()
const theme = flowMap()
const { open } = flowMapDialog

/** Read only while the dialog is open: a closed one follows no edit. */
const map = computed(() => {
  if (!open.value) return null
  void store.state.sceneVersion
  return prototypeFlowMap(store.graph, store.state.currentPageId)
})

const columns = computed(() => (map.value ? flowMapColumns(map.value) : []))
function headingOf(depth: number | null): string {
  if (depth === null) return m.value.flowMapUnreached
  return depth === 0 ? m.value.flowMapStart : m.value.flowMapClicks(depth)
}

/** The ways out of each screen, by its id. */
const waysOut = computed(() => {
  const { screens = [], links = [] } = map.value ?? {}
  const names = new Map(screens.map(({ id, name }) => [id, name]))
  const named = links.map((link) => ({ ...link, destination: names.get(link.to) ?? '' }))
  return new Map(Object.entries(groupBy(named, ({ from }) => from)))
})

function widthsOf({ id, width }: FlowMapScreen): number[] {
  return [width, ...breakpointsOf(store.graph, id).map((breakpoint) => breakpoint.width)]
}

function show(screenId: string) {
  open.value = false
  store.select([screenId])
  store.revealNodes([screenId])
}

function present(startId: string) {
  open.value = false
  store.stopPlay()
  store.startPlay({ startId })
}

const content = useTemplateRef<HTMLElement>('content')
const drawn = shallowRef<{ arrows: FlowMapArrow[]; width: number; height: number }>({
  arrows: [],
  width: 0,
  height: 0
})
/** How far below a card's top its arrows meet it, beside its picture. */
const ARROW_DROP = 40

/** Draws the arrows between the cards as they are laid out. */
function connect() {
  const root = content.value
  if (!root || !map.value) return
  const origin = root.getBoundingClientRect()
  // The dialog opens with a zoom, which scales what the window measures: back to the map's pixels.
  const zoom = origin.width / root.offsetWidth || 1
  const anchorOf = (id: string): FlowMapAnchor | null => {
    const card = root.querySelector(`[data-flow-screen="${CSS.escape(id)}"]`)
    if (!card) return null
    const { left, right, top } = card.getBoundingClientRect()
    return {
      left: (left - origin.left) / zoom,
      right: (right - origin.left) / zoom,
      y: (top - origin.top) / zoom + ARROW_DROP
    }
  }
  drawn.value = {
    arrows: flowMapArrows(map.value.links, anchorOf),
    width: root.scrollWidth,
    height: root.scrollHeight
  }
}

watch(map, connect, { flush: 'post' })
useResizeObserver(content, connect)
</script>

<template>
  <AppDialogRoot v-model:open="open" size="xl">
    <AppDialogHeader
      :heading="m.flowMapHeading"
      :description="m.flowMapDescription"
      :close-label="common.close"
    />
    <AppDialogBody :class="theme.body()" data-test-id="flow-map">
      <template v-if="map">
        <p v-if="map.screens.length === 0" :class="theme.empty()">{{ m.flowMapEmpty }}</p>
        <div v-else-if="map.links.length === 0" :class="theme.offer()">
          <span :class="theme.empty()">{{ m.flowMapNoLinks }}</span>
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
      </template>
      <div :class="theme.scroller()">
        <div ref="content" :class="theme.columns()">
          <FlowMapArrows v-bind="drawn" />
          <section
            v-for="{ depth, screens } in columns"
            :key="depth ?? 'none'"
            :data-flow-column="depth ?? 'none'"
            :class="theme.column()"
          >
            <h3 :class="theme.heading()">{{ headingOf(depth) }}</h3>
            <FlowMapCard
              v-for="screen in screens"
              :key="screen.id"
              :screen-id="screen.id"
              :name="screen.name"
              :start="screen.id === map?.startId"
              :widths="widthsOf(screen)"
              :links="waysOut.get(screen.id) ?? []"
              @show="show(screen.id)"
              @present="present(screen.id)"
            />
          </section>
        </div>
      </div>
    </AppDialogBody>
  </AppDialogRoot>
</template>
