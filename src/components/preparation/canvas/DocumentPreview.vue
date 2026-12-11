<script setup lang="ts">
import { useResizeObserver } from '@vueuse/core'
import { computed, onMounted, ref, useTemplateRef } from 'vue'

import { fitViewport } from '@kalka/core/editor'

import type { ShownDocumentPreview } from '@/app/document/preview'
import type { EditorPreparation } from '@/app/editor/preparation/types'
import { preparationLabel } from '@/components/preparation/presentation'

const { preview, preparation } = defineProps<{
  preview: ShownDocumentPreview
  /** What the document is still doing; null once it is open under the preview. */
  preparation: EditorPreparation | null
}>()

const layer = useTemplateRef<HTMLElement>('layer')
const size = ref({ width: 0, height: 0 })

function measure() {
  const element = layer.value
  if (element) size.value = { width: element.clientWidth, height: element.clientHeight }
}
onMounted(measure)
useResizeObserver(layer, measure)

/** Where the picture lies once the view fits the page, as the canvas places it when it opens. */
const placement = computed(() => {
  const { width, height } = size.value
  if (width <= 0 || height <= 0) return null
  const view = fitViewport(preview.fit, { width, height })
  return {
    left: `${view.panX + preview.bounds.x * view.zoom}px`,
    top: `${view.panY + preview.bounds.y * view.zoom}px`,
    width: `${preview.bounds.width * view.zoom}px`,
    height: `${preview.bounds.height * view.zoom}px`
  }
})
const label = computed(() => (preparation ? preparationLabel(preparation) : null))
</script>

<template>
  <Transition leave-active-class="transition-opacity duration-100" leave-to-class="opacity-0">
    <div
      ref="layer"
      data-test-id="document-preview"
      aria-hidden="true"
      class="pointer-events-none absolute inset-0 z-50 overflow-hidden bg-design-canvas"
    >
      <img
        v-if="placement"
        :src="preview.url"
        alt=""
        draggable="false"
        class="absolute max-w-none select-none"
        :style="placement"
      />
      <p
        v-if="label"
        role="status"
        class="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-panel/90 px-3 py-1 text-xs text-surface/70 shadow-sm"
      >
        {{ label }}
      </p>
    </div>
  </Transition>
</template>
