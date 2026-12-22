<script setup lang="ts">
import { useElementVisibility } from '@vueuse/core'
import { useTemplateRef } from 'vue'

import { useLayerPicture } from '@/components/assets-panel/useLayerPicture'
import { ASSET_GRID_THUMBNAIL_SIZE, ASSET_THUMBNAIL_RENDER_SCALE } from '@/constants'

/** A component's picture in a list, drawn only while it is in view. */
const { nodeId, alt, size } = defineProps<{ nodeId: string; alt: string; size: number }>()

const visible = useElementVisibility(useTemplateRef<HTMLElement>('frame'))
const { url } = useLayerPicture({
  layerId: () => nodeId,
  scale: (longestSide) => (size * ASSET_THUMBNAIL_RENDER_SCALE) / longestSide,
  paused: () => !visible.value
})
</script>

<template>
  <div
    ref="frame"
    data-slot="asset-thumbnail"
    class="flex shrink-0 items-center justify-center overflow-hidden rounded bg-canvas/60"
    :class="size === ASSET_GRID_THUMBNAIL_SIZE ? 'size-24' : 'size-10'"
  >
    <img
      v-if="url"
      :src="url"
      :alt
      class="max-h-full max-w-full object-contain"
      draggable="false"
    />
    <icon-hugeicons-component v-else class="size-4 text-component" aria-hidden="true" />
  </div>
</template>
