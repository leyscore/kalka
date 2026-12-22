<script setup lang="ts">
import { useObjectUrl } from '@vueuse/core'
import { shallowRef, watch } from 'vue'

import { renderNodesToImage } from '@kalka/core/io'
import type { SceneGraph } from '@kalka/scene-graph'

import { useEditorStore } from '@/app/editor/active-store'

/** A picture of one layer of a document that is not open. */
const { graph, nodeId, alt } = defineProps<{ graph: SceneGraph; nodeId: string; alt: string }>()
const editor = useEditorStore()

/** The longer side of the picture, in pixels. */
const PICTURE_SIZE = 320

async function draw(source: SceneGraph, id: string): Promise<Blob | null> {
  // Layers are drawn with Skia here, which loads the first time something needs it.
  const renderer = await editor.loadCanvasKit()
  const layer = source.getNode(id)
  const [page] = source.getPages()
  if (!renderer || !layer) return null
  const scale = PICTURE_SIZE / Math.max(layer.width, layer.height, 1)
  const options = { format: 'PNG', scale } as const
  const bytes = await renderNodesToImage(renderer.ck, renderer, source, page.id, [id], options)
  return bytes && new Blob([bytes], { type: 'image/png' })
}

const picture = shallowRef<Blob | null>(null)
const pictureURL = useObjectUrl(picture)
watch(
  [() => graph, () => nodeId],
  async ([source, id], _previous, onCleanup) => {
    let isCurrent = true
    onCleanup(() => {
      isCurrent = false
    })
    const drawn = await draw(source, id)
    if (isCurrent) picture.value = drawn
  },
  { immediate: true }
)
</script>

<template>
  <img
    v-if="pictureURL"
    :alt="alt"
    :src="pictureURL"
    class="max-h-[60vh] max-w-[80%] object-contain"
  />
  <icon-hugeicons-loading-03
    v-else
    class="size-5 animate-spin text-muted motion-reduce:animate-none"
  />
</template>
