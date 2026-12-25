<script setup lang="ts">
import { useDevicePixelRatio, useElementSize } from '@vueuse/core'
import { computed, ref, useTemplateRef, watchPostEffect } from 'vue'

import type { Size, Vector } from '@kalka/scene-graph/primitives'

import type { Stroke } from '@/app/editor/retouch/area'
import { paintStrokes } from '@/app/editor/retouch/change'
import { retouchTheme } from '@/theme/retouch'

/** An image to paint on with a round brush. Strokes are kept in the image's own pixels. */
const { src, brush, label } = defineProps<{
  src: string
  /** How wide the brush is on screen, in pixels. */
  brush: number
  label: string
}>()
const strokes = defineModel<readonly Stroke[]>({ required: true })
const ui = retouchTheme()

const image = ref<Size | null>(null)
const board = useTemplateRef<HTMLElement>('board')
const paint = useTemplateRef<HTMLCanvasElement>('paint')
const { width: shownWidth } = useElementSize(board)
const { pixelRatio } = useDevicePixelRatio()
/** How many pixels of the image one of the screen covers. */
const scale = computed(() =>
  image.value && shownWidth.value > 0 ? image.value.width / shownWidth.value : 1
)

/** As large as the window lets it be, in the image's own proportions. */
const frame = computed(() => {
  if (!image.value) return { visibility: 'hidden' as const }
  const { width, height } = image.value
  return { aspectRatio: `${width} / ${height}`, width: `min(100%, ${(56 * width) / height}vh)` }
})

function measure({ target }: Event) {
  if (!(target instanceof HTMLImageElement)) return
  image.value = { width: target.naturalWidth, height: target.naturalHeight }
}

/** Where the pointer is over the image, on screen; null when it is elsewhere. */
const pointer = ref<Vector | null>(null)
const painting = ref(false)

function pointOf({ clientX, clientY }: PointerEvent): Vector {
  const box = board.value?.getBoundingClientRect()
  return { x: clientX - (box?.x ?? 0), y: clientY - (box?.y ?? 0) }
}
const inImage = ({ x, y }: Vector): Vector => ({ x: x * scale.value, y: y * scale.value })

function start(event: PointerEvent) {
  if (event.button !== 0 || !image.value) return
  board.value?.setPointerCapture(event.pointerId)
  painting.value = true
  const points = [inImage(pointOf(event))]
  strokes.value = [...strokes.value, { size: brush * scale.value, points }]
}
function move(event: PointerEvent) {
  pointer.value = pointOf(event)
  const last = strokes.value.at(-1)
  if (!painting.value || !last) return
  const points = [...last.points, inImage(pointer.value)]
  strokes.value = [...strokes.value.slice(0, -1), { ...last, points }]
}
function leave() {
  if (!painting.value) pointer.value = null
}

watchPostEffect(() => {
  const canvas = paint.value
  const ink = canvas?.getContext('2d')
  if (!canvas || !ink || !image.value) return
  const density = pixelRatio.value / scale.value
  canvas.width = Math.round(image.value.width * density)
  canvas.height = Math.round(image.value.height * density)
  ink.scale(density, density)
  ink.strokeStyle = getComputedStyle(canvas).color
  paintStrokes(ink, strokes.value)
})
</script>

<template>
  <div
    ref="board"
    role="img"
    :aria-label="label"
    :class="ui.board()"
    :style="frame"
    data-test-id="retouch-board"
    @pointerdown.prevent="start"
    @pointermove="move"
    @pointerup="painting = false"
    @pointercancel="painting = false"
    @pointerleave="leave"
  >
    <img :src="src" alt="" draggable="false" :class="ui.image()" @load="measure" />
    <canvas ref="paint" class="text-accent" :class="ui.paint()" />
    <span
      v-if="pointer"
      aria-hidden="true"
      :class="ui.brush()"
      :style="{
        left: `${pointer.x}px`,
        top: `${pointer.y}px`,
        width: `${brush}px`,
        height: `${brush}px`
      }"
    />
  </div>
</template>
