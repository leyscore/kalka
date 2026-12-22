<script setup lang="ts">
import { computed } from 'vue'

import { playIslandRoots, type EditorState } from '@kalka/core/editor'

import Island from '#vue/canvas/islands/Island.vue'
import { useEditor } from '#vue/editor/context'

/**
 * The live islands of a previewing canvas pane, laid over the canvas at its pan and zoom. The
 * canvas leaves these layers to the islands; wheel gestures over them still pan and zoom it.
 */
const { view, canvas } = defineProps<{
  view: Pick<EditorState, 'panX' | 'panY' | 'zoom' | 'currentPageId' | 'play'>
  /** The canvas that wheel gestures over the islands are passed on to. */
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
