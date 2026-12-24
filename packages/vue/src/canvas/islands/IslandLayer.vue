<script setup lang="ts">
import { computed } from 'vue'

import { playIslandRoots, type EditorState } from '@kalka/core/editor'

import Island from '#vue/canvas/islands/Island.vue'
import { useEditor } from '#vue/editor/context'

/**
 * Holds one island per live control of the page a pane previews, and follows the pane's view. A
 * wheel event that lands on an island is sent on to the canvas, so the view keeps moving under it.
 */
const { view, canvas } = defineProps<{
  view: Pick<EditorState, 'panX' | 'panY' | 'zoom' | 'currentPageId' | 'play'>
  canvas: HTMLElement | null
}>()

const editor = useEditor()

const islands = computed(() => {
  void editor.state.sceneVersion
  const roots = view.play ? playIslandRoots(editor.graph, view.currentPageId) : []
  return roots.map((id) => {
    const { x, y } = editor.graph.getAbsolutePosition(id)
    return { id, style: { left: `${x}px`, top: `${y}px` } }
  })
})

const placement = computed(() => ({
  transform: `translate(${view.panX}px, ${view.panY}px) scale(${view.zoom})`
}))

function passToCanvas(event: WheelEvent) {
  if (!canvas) return
  event.preventDefault()
  canvas.dispatchEvent(new WheelEvent('wheel', event))
}
</script>

<template>
  <div
    v-if="view.play"
    data-test-id="play-islands"
    class="pointer-events-none absolute inset-0 overflow-hidden"
    @wheel="passToCanvas"
  >
    <div class="absolute top-0 left-0 origin-top-left" :style="placement">
      <Island
        v-for="{ id, style } in islands"
        :key="id"
        :root-id="id"
        :revision="view.play.revision"
        :style="style"
        class="pointer-events-auto absolute"
      />
    </div>
  </div>
</template>
