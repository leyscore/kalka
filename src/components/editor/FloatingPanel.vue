<script setup lang="ts">
import { useElementSize, useParentElement } from '@vueuse/core'
import { computed, ref } from 'vue'

import { useI18n, vTestId } from '@kalka/vue'

import {
  FLOATING_PANEL_MIN,
  floatingBox,
  setFloatingBox,
  setPanelPlacement,
  type FloatingBox,
  type WorkspaceSide
} from '@/app/shell/workspace/layout'
import IconButton from '@/components/ui/button/IconButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { floatingPanel } from '@/theme/panel/floating'

/**
 * A side panel taken out of its column: a card over the canvas, moved by its header and resized
 * from its inner bottom corner, that remembers its box. Its buttons put it back in its column or
 * hide it.
 */
const { side, heading } = defineProps<{ side: WorkspaceSide; heading: string }>()

const { editor } = useI18n()
const styles = floatingPanel()
const parent = useParentElement()
const { width: areaWidth, height: areaHeight } = useElementSize(parent)

/** The box while a gesture runs; the stored one otherwise. */
const live = ref<FloatingBox | null>(null)
const box = computed(() => live.value ?? floatingBox(side))

const EDGE_GAP = 8
/** The box kept inside the canvas area, however the window shrank since it was placed. */
const placed = computed(() => {
  const { x, y, width, height } = box.value
  const maxWidth = Math.max(FLOATING_PANEL_MIN.width, areaWidth.value - 2 * EDGE_GAP)
  const w = Math.min(width, maxWidth)
  const maxX = Math.max(EDGE_GAP, areaWidth.value - w - EDGE_GAP)
  const maxY = Math.max(EDGE_GAP, areaHeight.value - FLOATING_PANEL_MIN.height)
  const top = Math.min(Math.max(EDGE_GAP, y), maxY)
  return {
    x: Math.min(Math.max(EDGE_GAP, x), maxX),
    y: top,
    width: w,
    height: Math.min(height, Math.max(FLOATING_PANEL_MIN.height, areaHeight.value - top - EDGE_GAP))
  }
})

const style = computed(() => ({
  [side]: `${placed.value.x}px`,
  top: `${placed.value.y}px`,
  width: `${placed.value.width}px`,
  height: `${placed.value.height}px`
}))

type Gesture = 'move' | 'resize'
let gesture: { kind: Gesture; x: number; y: number; pointerId: number; from: FloatingBox } | null =
  null

function begin(kind: Gesture, event: PointerEvent) {
  if (event.button !== 0) return
  // The header's buttons take their own clicks.
  if (kind === 'move' && event.target instanceof Element && event.target.closest('button')) return
  gesture = {
    kind,
    x: event.clientX,
    y: event.clientY,
    pointerId: event.pointerId,
    from: { ...placed.value }
  }
  if (event.currentTarget instanceof HTMLElement) {
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  event.preventDefault()
}

function update(event: PointerEvent) {
  if (!gesture || event.pointerId !== gesture.pointerId) return
  // The right panel counts from the right edge, so moving right brings it closer to its side.
  const dx = (event.clientX - gesture.x) * (side === 'left' ? 1 : -1)
  const dy = event.clientY - gesture.y
  const from = gesture.from
  live.value =
    gesture.kind === 'move'
      ? { ...from, x: from.x + dx, y: from.y + dy }
      : {
          ...from,
          width: Math.max(FLOATING_PANEL_MIN.width, from.width + dx),
          height: Math.max(FLOATING_PANEL_MIN.height, from.height + dy)
        }
}

function end() {
  if (!gesture) return
  gesture = null
  if (live.value) setFloatingBox(side, placed.value)
  live.value = null
}
</script>

<template>
  <section
    v-test-id="`floating-panel-${side}`"
    data-canvas-obstacle
    :data-side="side"
    :aria-label="heading"
    :class="styles.root()"
    :style="style"
  >
    <header
      :class="styles.header()"
      @pointerdown="begin('move', $event)"
      @pointermove="update"
      @pointerup="end"
      @pointercancel="end"
    >
      <Tip :label="editor.movePanel">
        <span :class="styles.title()">
          <icon-hugeicons-drag-drop-vertical :class="styles.grip()" />
          {{ heading }}
        </span>
      </Tip>
      <IconButton
        :label="editor.dockPanel"
        :data-test-id="`floating-panel-${side}-dock`"
        :class="styles.action()"
        @click="setPanelPlacement(side, 'docked')"
      >
        <icon-hugeicons-panel-left v-if="side === 'left'" class="size-3.5" />
        <icon-hugeicons-panel-right v-else class="size-3.5" />
      </IconButton>
      <IconButton
        :label="editor.hidePanel"
        :data-test-id="`floating-panel-${side}-hide`"
        :class="styles.action()"
        @click="setPanelPlacement(side, 'hidden')"
      >
        <icon-hugeicons-view-off class="size-3.5" />
      </IconButton>
    </header>
    <div :class="styles.body()">
      <slot />
    </div>
    <Tip :label="editor.resizePanel">
      <span
        aria-hidden="true"
        :class="styles.resize()"
        @pointerdown="begin('resize', $event)"
        @pointermove="update"
        @pointerup="end"
        @pointercancel="end"
      />
    </Tip>
  </section>
</template>
