<script setup lang="ts">
import type { Asset } from '@/app/editor/assets/catalog'
import { layerIcon } from '@/app/editor/icons/layers'
import { useLayerPicture } from '@/components/assets-panel/useLayerPicture'
import { slotClasses } from '@/components/ui/styles'
import { assetPreview } from '@/theme/assets/details'

/** The large picture of the details dialog, which fits its frame without blowing up small layers. */
const { asset } = defineProps<{ asset: Asset }>()

const { url, drawing } = useLayerPicture({
  layerId: () => (asset.origin === 'document' ? asset.componentId : null),
  scale: (longestSide) => Math.min(176 / longestSide, 2)
})
const classes = slotClasses(assetPreview())
</script>

<template>
  <div data-test-id="asset-details-preview" :class="classes.root">
    <img
      v-if="url"
      data-test-id="asset-details-preview-image"
      :src="url"
      :alt="`${asset.name} preview`"
      :class="classes.picture"
    />
    <div v-else :class="classes.placeholder">
      <icon-hugeicons-loading-03 v-if="drawing" :class="classes.spinner" />
      <component
        :is="layerIcon({ type: asset.type, layoutMode: 'NONE' })"
        v-else
        :class="classes.icon"
      />
      <p :class="classes.name">{{ asset.name }}</p>
    </div>
  </div>
</template>
