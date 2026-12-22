<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { computed, ref, useTemplateRef } from 'vue'

import { mayShowAtRest } from '@kalka/scene-graph'
import {
  useSceneComputed,
  useStateMessages,
  useStatePreview,
  type PreviewedState
} from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { openPageState } from '@/app/editor/page-states/preview'
import { statePreview } from '@/theme/panel/page-states'

/**
 * The page of the state open in the panel, over its artboard: under the pointer, or in a window of
 * another width. The artboard itself stays as it is.
 */
const { background, view } = defineProps<{
  view: { panX: number; panY: number; zoom: number; currentPageId: string }
  /** What is behind the artboards. */
  background: string
}>()

const store = useEditorStore()
const open = openPageState(store)
const texts = useStateMessages()
const theme = statePreview()
const host = useTemplateRef<HTMLElement>('page')
const height = ref(0)
const { width: canvasWidth } = useElementSize(useTemplateRef<HTMLElement>('root'))
/** Room for the rulers, and for the label above the artboard. */
const EDGE = 32

/** A window the state's `@media` applies in, as near the artboard's own as it can be. */
function widthFor(own: number): number {
  const media = open.value?.when.media ?? []
  return media.reduce(
    (width, { min, max }) => Math.min(Math.max(width, min ?? 0), max ?? Infinity),
    own
  )
}

const artboard = useSceneComputed(() => {
  const node = open.value && store.graph.getNode(open.value.artboardId)
  if (!node?.written || node.parentId !== view.currentPageId) return null
  const { x, y } = store.graph.getAbsolutePosition(node.id)
  return { node, written: node.written, x, y, width: node.width, height: node.height }
})

const previewed = computed<PreviewedState | null>((before) => {
  const shown = artboard.value
  const state = open.value
  if (!shown || !state || mayShowAtRest(state.when, shown.width)) return null
  const next = {
    graph: store.graph,
    artboard: shown.node,
    written: state.draft ?? shown.written,
    when: state.when,
    width: widthFor(shown.width)
  }
  const isSame =
    before?.written === next.written &&
    before.when === next.when &&
    before.artboard === next.artboard &&
    before.width === next.width
  return isSame ? before : next
})
useStatePreview(
  host,
  () => previewed.value,
  (tall) => (height.value = tall)
)

const px = (value: number) => `${value}px`
const styles = computed(() => {
  const shown = artboard.value
  const page = previewed.value
  if (!shown || !page) return null
  const { panX, panY, zoom } = view
  const left = shown.x * zoom + panX
  const top = shown.y * zoom + panY
  return {
    cover: {
      // One pixel more all around: an edge between two pixels would show through.
      left: px(left - 1),
      top: px(top - 1),
      width: px(Math.max(shown.width, page.width) * zoom + 2),
      height: px(Math.max(shown.height, height.value) * zoom + 2),
      background
    },
    page: { left: px(left), top: px(top), transform: `scale(${zoom})` },
    // Beside the artboard's name, and in sight while that corner is not.
    label: {
      left: px(Math.min(left + shown.width * zoom, canvasWidth.value - EDGE)),
      top: px(Math.max(top - EDGE, EDGE))
    }
  }
})
</script>

<template>
  <div v-if="styles" ref="root" :class="theme.root()" data-test-id="state-preview">
    <div :class="theme.cover()" :style="styles.cover" />
    <div ref="page" :class="theme.page()" :style="styles.page" />
    <span :class="theme.label()" :style="styles.label">
      {{ texts.preview({ state: open?.label ?? '' }) }}
    </span>
  </div>
</template>
