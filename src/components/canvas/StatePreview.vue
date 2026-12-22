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
import { openPageState, playingPage } from '@/app/editor/page-states/preview'
import { statePreview } from '@/theme/panel/page-states'

/**
 * The page of the state open in the panel, over its artboard: under the pointer, or in a window of
 * another width; or the page with what moves in it playing. The artboard itself stays as it is.
 */
const { background, view } = defineProps<{
  view: { panX: number; panY: number; zoom: number; currentPageId: string }
  /** What is behind the artboards. */
  background: string
}>()

const store = useEditorStore()
const open = openPageState(store)
const playing = playingPage(store)
const texts = useStateMessages()
const theme = statePreview()
const host = useTemplateRef<HTMLElement>('page')
const height = ref(0)
const { width: canvasWidth } = useElementSize(useTemplateRef<HTMLElement>('root'))
/** Room for the rulers, and for the label above the artboard. */
const EDGE = 32

/** A window the state's `@media` applies in, as near the artboard's own as it can be. */
function widthFor(own: number): number {
  const media = playing.value ? [] : (open.value?.when.media ?? [])
  return media.reduce(
    (width, { min, max }) => Math.min(Math.max(width, min ?? 0), max ?? Infinity),
    own
  )
}

const artboard = useSceneComputed(() => {
  const id = playing.value ?? open.value?.artboardId
  const node = id ? store.graph.getNode(id) : undefined
  if (!node?.written || node.parentId !== view.currentPageId) return null
  const { x, y } = store.graph.getAbsolutePosition(node.id)
  return { node, written: node.written, x, y, width: node.width, height: node.height }
})

const IN_NO_STATE: PreviewedState['when'] = { states: [] }

const previewed = computed<PreviewedState | null>((before) => {
  const shown = artboard.value
  const plays = playing.value !== null
  const state = plays ? null : open.value
  if (!shown || (!plays && (!state || mayShowAtRest(state.when, shown.width)))) return null
  const next = {
    graph: store.graph,
    artboard: shown.node,
    written: state?.draft ?? shown.written,
    when: state?.when ?? IN_NO_STATE,
    plays,
    width: widthFor(shown.width)
  }
  const isSame =
    before?.written === next.written &&
    before.when === next.when &&
    before.plays === plays &&
    before.artboard === next.artboard &&
    before.width === next.width
  return isSame ? before : next
})
useStatePreview(host, () => previewed.value, {
  onHeight: (tall) => (height.value = tall),
  onEnd: () => (playing.value = null)
})
const label = computed(() =>
  playing.value ? texts.value.playing : texts.value.preview({ state: open.value?.label ?? '' })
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
      {{ label }}
    </span>
  </div>
</template>
