<script setup lang="ts">
import { useFileDialog } from '@vueuse/core'
import { clamp } from 'es-toolkit/math'
import { computed } from 'vue'

import { hasImageFilters, IMAGE_FILTER_KEYS, imageFilterValue } from '@kalka/scene-graph'
import type { Fill, ImageFilterKey, ImageScaleMode } from '@kalka/scene-graph'
import { useEffectMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { fillPicker } from '@/theme/fill-picker'

import ImageAdjustmentSlider from './ImageAdjustmentSlider.vue'
import { useStoredMedia } from './stored-media'

/** An image paint: the picture, how it fits the layer, and Figma's adjustments of it. */
const { fill } = defineProps<{ fill: Fill }>()
const emit = defineEmits<{ update: [fill: Fill] }>()

const store = useEditorStore()
const labels = useEffectMessages()
const ui = fillPicker()
const picture = useStoredMedia(() => fill.imageHash)

const update = (change: Partial<Fill>) => emit('update', { ...fill, ...change })

const { open: chooseImage, onChange: onImageChosen } = useFileDialog({
  accept: 'image/png,image/jpeg,image/webp',
  multiple: false
})
onImageChosen(async (files) => {
  const bytes = await files?.item(0)?.arrayBuffer()
  if (!bytes) return
  update({
    type: 'IMAGE',
    imageHash: store.storeImage(new Uint8Array(bytes)),
    imageScaleMode: fill.imageScaleMode ?? 'FILL'
  })
})

const scaleModes = computed<{ value: ImageScaleMode; label: string }[]>(() => [
  { value: 'FILL', label: labels.value.imageFill },
  { value: 'FIT', label: labels.value.imageFit },
  { value: 'CROP', label: labels.value.imageCrop },
  { value: 'TILE', label: labels.value.imageTile }
])

const adjusted = computed(() => hasImageFilters(fill.filters))
/** Adjustments run from -100 to 100 in the panel and from -1 to 1 on the paint. */
const adjustments = computed(() =>
  IMAGE_FILTER_KEYS.map((key) => ({
    key,
    label: labels.value[key],
    value: Math.round(imageFilterValue(fill.filters, key) * 100)
  }))
)

function adjust(key: ImageFilterKey, value: number) {
  const filters = { ...fill.filters, [key]: clamp(value / 100, -1, 1) }
  update({ filters: hasImageFilters(filters) ? filters : undefined })
}
</script>

<template>
  <div :class="ui.media()">
    <div v-if="picture" :class="ui.preview()">
      <img :src="picture" :class="ui.previewImage()" />
    </div>
    <AppButton
      variant="outline"
      data-test-id="fill-picker-choose-image"
      :class="ui.choose()"
      @click="chooseImage()"
    >
      <template #leading><icon-hugeicons-image-01 class="size-3" /></template>
      {{ fill.imageHash ? labels.replaceImage : labels.chooseImage }}
    </AppButton>
    <AppSelect
      :model-value="fill.imageScaleMode ?? 'FILL'"
      :options="scaleModes"
      @update:model-value="update({ imageScaleMode: $event })"
    />
    <div data-slot="image-adjustments" :class="ui.adjustments()">
      <div :class="ui.heading()">
        <span :class="ui.headingText()">{{ labels.adjustments }}</span>
        <IconButton
          v-if="adjusted"
          data-test-id="image-adjustments-reset"
          :label="labels.resetAdjustments"
          @click="update({ filters: undefined })"
        >
          <icon-hugeicons-refresh-cw class="size-3" />
        </IconButton>
      </div>
      <ImageAdjustmentSlider
        v-for="{ key, label, value } in adjustments"
        :key
        :label
        :model-value="value"
        :data-property="`image-${key}`"
        @update:model-value="adjust(key, $event)"
        @commit="adjust(key, $event)"
      />
    </div>
  </div>
</template>
