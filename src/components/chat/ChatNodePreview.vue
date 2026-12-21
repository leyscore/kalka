<script setup lang="ts">
import { useObjectUrl } from '@vueuse/core'
import { shallowRef, watch } from 'vue'

import type { Editor } from '@kalka/core/editor'
import { renderNodesToImage } from '@kalka/core/io'
import { loadCanvasKit } from '@kalka/vue'

import { slotClasses } from '@/components/ui/styles'
import { chatLayerThumbnailTheme } from '@/theme/chat/attachment'

/** A layer the message is about, drawn small beside its name. */
const { editor, layerId } = defineProps<{ editor: Editor; layerId: string }>()

/** The longest side it is drawn at, for sharp edges on dense screens. */
const DRAWN_SIZE = 40
const classes = slotClasses(chatLayerThumbnailTheme())
const drawing = shallowRef<Blob>()
const url = useObjectUrl(drawing)

async function draw(id: string, isStale: () => boolean) {
  // The thumbnail is drawn with Skia, loaded the first time a preview needs it.
  const renderer = await loadCanvasKit(editor)
  const layer = editor.graph.getNode(id)
  if (isStale() || !renderer || !layer) return
  const png = await renderNodesToImage(
    renderer.ck,
    renderer,
    editor.graph,
    editor.state.currentPageId,
    [id],
    { format: 'PNG', scale: DRAWN_SIZE / Math.max(layer.width, layer.height, 1) }
  )
  if (!isStale()) drawing.value = png ? new Blob([png], { type: 'image/png' }) : undefined
}

watch(
  () => layerId,
  (id, _, onCleanup) => {
    let stale = false
    onCleanup(() => (stale = true))
    void draw(id, () => stale)
  },
  { immediate: true }
)
</script>

<template>
  <img v-if="url" alt="" :src="url" :class="[classes.root, classes.picture]" />
  <div v-else :class="[classes.root, classes.pending]">
    <icon-hugeicons-box :class="classes.pendingIcon" aria-hidden="true" />
  </div>
</template>
