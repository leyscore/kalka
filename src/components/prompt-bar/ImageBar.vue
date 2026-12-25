<script setup lang="ts">
import { computed, useTemplateRef } from 'vue'

import { imageDimensions } from '@kalka/scene-graph'
import { useMediaMessages } from '@kalka/vue'

import { selectionPrompt } from '@/app/ai/chat/prompt-bar'
import { useEditorStore } from '@/app/editor/active-store'
import { useDrawingKeyOrigins } from '@/app/editor/drawing-services/keys'
import { drawingServiceOf } from '@/app/editor/drawing-services/services'
import {
  canEnlarge,
  enlarged,
  ENLARGEMENTS,
  enlargementPrice,
  enlargePicture,
  isRetouching,
  openRetouch,
  REMOVAL_PRICES,
  removeBackground,
  removerOf,
  selectedPicture,
  startFromPicture,
  type LayerPicture
} from '@/app/editor/retouch'
import { formatNumber } from '@/app/i18n/number'
import { formatPrice } from '@/app/i18n/price'
import { aiHidden } from '@/app/settings/preferences/store'
import Tip from '@/components/ui/overlay/Tip.vue'
import { selectionBarTheme } from '@/theme/chat/prompt-bar'

import type { SelectionChoice } from './handle'
import SelectionBarMenu from './SelectionBarMenu.vue'
import { useBarUnder, type CanvasView } from './useBarUnder'

/** Under the image selected, what can be done to it without leaving the canvas. */
const { view } = defineProps<{ view: CanvasView }>()
const store = useEditorStore()
const media = useMediaMessages()
const ui = selectionBarTheme()
const prompt = selectionPrompt()

/** The image to retouch. A screen that shows one has its own bar, and keeps it. */
const picture = computed<LayerPicture | null>(() => {
  void store.state.sceneVersion
  if (aiHidden.value || prompt.value?.store === store) return null
  const found = selectedPicture(store)
  const layer = found && store.graph.getNode(found.id)
  const isScreen = layer?.type === 'FRAME' && layer.parentId === view.currentPageId
  return isScreen ? null : found
})

const layer = useTemplateRef<HTMLElement>('layer')
const bar = useTemplateRef<HTMLElement>('bar')
const { shown, position } = useBarUnder(store, {
  layer,
  bar,
  view: () => view,
  target: () => picture.value?.id ?? null
})
const busy = computed(() => isRetouching(store))

const keys = useDrawingKeyOrigins()
const removalPrice = computed(() => {
  const service = removerOf(keys.value ?? {})
  const price = formatPrice(REMOVAL_PRICES[service])
  return media.value.priceAt({ price, provider: drawingServiceOf(service).name })
})

const enlargements = computed<SelectionChoice[]>(() => {
  const asked = picture.value
  const bytes = asked && store.graph.images.get(asked.hash)
  const size = bytes ? imageDimensions(bytes) : null
  if (!asked || !size) return []
  const labels = { 2: media.value.enlargeTwice, 4: media.value.enlargeFourTimes }
  return ENLARGEMENTS.filter((factor) => canEnlarge(size, factor)).map((factor) => {
    const { width, height } = enlarged(size, factor)
    const price = formatPrice(enlargementPrice(size, factor))
    return {
      label: labels[factor],
      hint: `${media.value.pixels({ width: formatNumber(width), height: formatNumber(height) })}. ${media.value.priceAt({ price, provider: drawingServiceOf('fal').name })}`,
      run: () => void enlargePicture(store, asked, factor)
    }
  })
})
</script>

<template>
  <div ref="layer" :class="ui.layer()">
    <div
      v-if="shown && picture"
      ref="bar"
      role="toolbar"
      :aria-label="media.editImage"
      :class="ui.bar()"
      :style="position"
      data-test-id="image-bar"
      @pointerdown.stop
    >
      <div :class="ui.actions()">
        <Tip as-child :label="removalPrice">
          <button
            type="button"
            :class="ui.action()"
            :disabled="busy"
            @click="removeBackground(store, picture)"
          >
            <icon-hugeicons-image-remove-01 aria-hidden="true" :class="ui.icon()" />
            {{ media.removeBackground }}
          </button>
        </Tip>
        <button type="button" :class="ui.action()" :disabled="busy" @click="openRetouch(picture)">
          <icon-hugeicons-eraser-01 aria-hidden="true" :class="ui.icon()" />
          {{ media.eraseOrChange }}
        </button>
        <SelectionBarMenu
          v-if="enlargements.length > 0"
          :label="media.enlarge"
          :heading="media.enlargeHint"
          :choices="enlargements"
          :disabled="busy"
        >
          <template #icon>
            <icon-hugeicons-arrow-expand-01 aria-hidden="true" :class="ui.icon()" />
          </template>
        </SelectionBarMenu>
        <button type="button" :class="ui.action()" @click="startFromPicture(store, picture)">
          <icon-hugeicons-image-add-01 aria-hidden="true" :class="ui.icon()" />
          {{ media.startFromImage }}
        </button>
      </div>
    </div>
  </div>
</template>
