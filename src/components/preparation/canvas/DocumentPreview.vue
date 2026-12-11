<script setup lang="ts">
import { useResizeObserver } from '@vueuse/core'
import { computed, onMounted, ref, shallowRef, useTemplateRef } from 'vue'

import { SELECTION_COLOR } from '@kalka/core/constants'
import { fitViewport } from '@kalka/core/editor'
import { colorToCSS } from '@kalka/scene-graph/color'
import type { Vector } from '@kalka/scene-graph/primitives'
import { createWheelSteps } from '@kalka/vue'

import type { PreviewView, ShownDocumentPreview } from '@/app/document/preview'
import type { EditorPreparation } from '@/app/editor/preparation/types'
import type { PreviewArtboard } from '@/app/storage/document-previews'
import { preparationLabel } from '@/components/preparation/presentation'

import {
  usePreviewSharpening,
  type DrawPreviewArtboard,
  type SharpArtboard
} from './usePreviewSharpening'

const { preview, preparation, draw } = defineProps<{
  preview: ShownDocumentPreview
  /** Draws one of the preview's artboards sharp; absent where the app cannot. */
  draw?: DrawPreviewArtboard
  /** What the document is still doing; null once it is open under the preview. */
  preparation: EditorPreparation | null
}>()

const emit = defineEmits<{
  /** The person panned or zoomed the picture. */
  move: [view: PreviewView]
  /** The person clicked an artboard, or beside them all. */
  pick: [id: string | null]
}>()

/** How far a press may move and still be a click. */
const CLICK_SLOP = 4
const SELECTION = colorToCSS(SELECTION_COLOR)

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

/** Pixels per canvas unit the picture holds, once it is read. */
const pictureScale = ref(Infinity)
function onPictureLoad(event: Event) {
  const image = event.target
  if (image instanceof HTMLImageElement && preview.bounds.width > 0)
    pictureScale.value = image.naturalWidth / preview.bounds.width
}

const { sharp } = usePreviewSharpening({
  view,
  size,
  artboards: () => preview.artboards,
  pictureScale: () => pictureScale.value,
  draw: () => draw
})

const painted = new WeakSet<HTMLCanvasElement>()
/** Shows a sharp drawing in its canvas, once per canvas. */
function paint(element: unknown, drawn: SharpArtboard) {
  if (!(element instanceof HTMLCanvasElement) || painted.has(element)) return
  painted.add(element)
  element.width = drawn.bitmap.width
  element.height = drawn.bitmap.height
  element.getContext('2d')?.drawImage(drawn.bitmap, 0, 0)
}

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
/** How far the pointer went since it was pressed, to tell a click from a drag. */
let travelled = 0
const hovered = shallowRef<PreviewArtboard | null>(null)
const picked = shallowRef<PreviewArtboard | null>(null)

/** The artboard under a point of the window: the topmost whose box holds it. */
function artboardAt(event: PointerEvent): PreviewArtboard | null {
  const at = view.value
  const element = layer.value
  if (!at || !element) return null
  const rect = element.getBoundingClientRect()
  const x = (event.clientX - rect.left - at.panX) / at.zoom
  const y = (event.clientY - rect.top - at.panY) / at.zoom
  return (
    preview.artboards.findLast(
      (box) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height
    ) ?? null
  )
}

function onPointerDown(event: PointerEvent) {
  dragged = { x: event.clientX, y: event.clientY }
  travelled = 0
  layer.value?.setPointerCapture(event.pointerId)
}

function onPointerMove(event: PointerEvent) {
  const at = view.value
  if (!dragged || !at) {
    hovered.value = artboardAt(event)
    return
  }
  const dx = event.clientX - dragged.x
  const dy = event.clientY - dragged.y
  travelled += Math.hypot(dx, dy)
  dragged = { x: event.clientX, y: event.clientY }
  if (travelled > CLICK_SLOP) moveTo({ ...at, panX: at.panX + dx, panY: at.panY + dy })
}

function onPointerUp(event: PointerEvent) {
  const clicked = dragged !== null && travelled <= CLICK_SLOP
  dragged = null
  if (!clicked) return
  picked.value = artboardAt(event)
  emit('pick', picked.value?.id ?? null)
}

function onPointerCancel() {
  dragged = null
}

/** Where an artboard's box lies in the view. */
function outline(box: PreviewArtboard | null) {
  const at = view.value
  if (!box || !at) return null
  return {
    left: `${at.panX + box.x * at.zoom}px`,
    top: `${at.panY + box.y * at.zoom}px`,
    width: `${box.width * at.zoom}px`,
    height: `${box.height * at.zoom}px`,
    borderColor: SELECTION
  }
}
const hoveredOutline = computed(() =>
  hovered.value === picked.value ? null : outline(hovered.value)
)
const pickedOutline = computed(() => outline(picked.value))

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
      @pointercancel="onPointerCancel"
      @pointerleave="hovered = null"
    >
      <img
        v-if="placement"
        :src="preview.url"
        alt=""
        draggable="false"
        class="pointer-events-none absolute max-w-none select-none"
        :style="placement"
        @load="onPictureLoad"
      />
      <canvas
        v-for="[id, drawn] in sharp"
        :key="`${id}:${drawn.scale}`"
        :ref="(element) => paint(element, drawn)"
        data-test-id="document-preview-sharp"
        class="pointer-events-none absolute"
        :style="{ ...outline(drawn.artboard), borderColor: undefined }"
      />
      <div
        v-if="hoveredOutline"
        class="pointer-events-none absolute border"
        :style="hoveredOutline"
      />
      <div
        v-if="pickedOutline"
        data-test-id="document-preview-picked"
        class="pointer-events-none absolute border-2"
        :style="pickedOutline"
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
