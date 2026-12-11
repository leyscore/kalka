<script setup lang="ts">
import { useResizeObserver } from '@vueuse/core'
import { computed, onMounted, ref, shallowRef, useTemplateRef } from 'vue'

import { fitViewport } from '@kalka/core/editor'
import type { Vector } from '@kalka/scene-graph/primitives'
import { createWheelSteps } from '@kalka/vue'

import type { PreviewView, ShownDocumentPreview } from '@/app/document/preview'
import type { EditorPreparation } from '@/app/editor/preparation/types'
import { preparationLabel } from '@/components/preparation/presentation'

const { preview, preparation } = defineProps<{
  preview: ShownDocumentPreview
  /** What the document is still doing; null once it is open under the preview. */
  preparation: EditorPreparation | null
}>()

const emit = defineEmits<{
  /** The person panned or zoomed the picture. */
  move: [view: PreviewView]
}>()

/** The zooms a preview moves between, as the canvas does. */
const PREVIEW_MIN_ZOOM = 0.02
const PREVIEW_MAX_ZOOM = 256

const layer = useTemplateRef<HTMLElement>('layer')
const size = ref({ width: 0, height: 0 })

function measure() {
  const element = layer.value
  if (element) size.value = { width: element.clientWidth, height: element.clientHeight }
}
onMounted(measure)
useResizeObserver(layer, measure)

/** Where the person moved the view to; the fitted view until they do. */
const moved = shallowRef<PreviewView | null>(null)
const view = computed(() => {
  const { width, height } = size.value
  if (width <= 0 || height <= 0) return null
  return moved.value ?? fitViewport(preview.fit, { width, height })
})

/** Where the picture lies in the view, as the canvas places the page when it opens. */
const placement = computed(() => {
  const at = view.value
  if (!at) return null
  return {
    left: `${at.panX + preview.bounds.x * at.zoom}px`,
    top: `${at.panY + preview.bounds.y * at.zoom}px`,
    width: `${preview.bounds.width * at.zoom}px`,
    height: `${preview.bounds.height * at.zoom}px`
  }
})

function moveTo(next: PreviewView) {
  moved.value = next
  emit('move', next)
}

const wheelStep = createWheelSteps()

/** The wheel pans and zooms the picture as it does the canvas, around the pointer. */
function onWheel(event: WheelEvent) {
  const at = view.value
  const element = layer.value
  if (!at || !element) return
  const step = wheelStep(event)
  if (step.kind === 'pan') {
    moveTo({ ...at, panX: at.panX - step.dx, panY: at.panY - step.dy })
    return
  }
  const rect = element.getBoundingClientRect()
  const x = event.clientX - rect.left
  const y = event.clientY - rect.top
  const zoom = Math.max(PREVIEW_MIN_ZOOM, Math.min(PREVIEW_MAX_ZOOM, at.zoom * step.scale))
  const ratio = zoom / at.zoom
  moveTo({ zoom, panX: x - (x - at.panX) * ratio, panY: y - (y - at.panY) * ratio })
}

let dragged: Vector | null = null

function onPointerDown(event: PointerEvent) {
  dragged = { x: event.clientX, y: event.clientY }
  layer.value?.setPointerCapture(event.pointerId)
}

function onPointerMove(event: PointerEvent) {
  const at = view.value
  if (!dragged || !at) return
  moveTo({
    ...at,
    panX: at.panX + event.clientX - dragged.x,
    panY: at.panY + event.clientY - dragged.y
  })
  dragged = { x: event.clientX, y: event.clientY }
}

function onPointerUp() {
  dragged = null
}

const label = computed(() => (preparation ? preparationLabel(preparation) : null))
</script>

<template>
  <Transition leave-active-class="transition-opacity duration-100" leave-to-class="opacity-0">
    <div
      ref="layer"
      data-test-id="document-preview"
      aria-hidden="true"
      class="absolute inset-0 z-50 cursor-grab touch-none overflow-hidden bg-design-canvas active:cursor-grabbing"
      @wheel.prevent="onWheel"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
    >
      <img
        v-if="placement"
        :src="preview.url"
        alt=""
        draggable="false"
        class="pointer-events-none absolute max-w-none select-none"
        :style="placement"
      />
      <p
        v-if="label"
        role="status"
        class="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-panel/90 px-3 py-1 text-xs text-surface/70 shadow-sm"
      >
        {{ label }}
      </p>
    </div>
  </Transition>
</template>
