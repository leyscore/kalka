<script setup lang="ts">
import { clamp } from 'es-toolkit'
import { tv } from 'tailwind-variants'
import { computed, ref, useTemplateRef } from 'vue'
import type { HTMLAttributes } from 'vue'

import type { LayoutAlign, LayoutCounterAlign } from '@kalka/scene-graph'

import { slotClasses, type ThemeUI } from '@/components/ui/styles'
import theme from '@/theme/layout-alignment'

interface AlignmentCell {
  primary: LayoutAlign
  counter: LayoutCounterAlign
  label: string
  active: boolean
}

/** A three by three grid of places. It is one tab stop; the arrow keys move between its cells. */
const {
  cells,
  class: className,
  label,
  ui
} = defineProps<{
  cells: readonly AlignmentCell[]
  label: string
  class?: HTMLAttributes['class']
  ui?: ThemeUI<typeof theme>
}>()
const emit = defineEmits<{ select: [primary: LayoutAlign, counter: LayoutCounterAlign] }>()

const alignment = tv(theme)
const classes = computed(() => {
  const own = { slot: 'grid' as const, class: className }
  return {
    on: slotClasses(alignment({ active: true }), ui, own),
    off: slotClasses(alignment({ active: false }), ui, own)
  }
})

const buttons = useTemplateRef<HTMLButtonElement[]>('buttons')
const focused = ref<number>()
const tabStop = computed(() => {
  const active = cells.findIndex((cell) => cell.active)
  return focused.value ?? Math.max(active, 0)
})

const COLUMNS = 3
const STEPS: Partial<Record<string, readonly [rows: number, columns: number]>> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1]
}

/** The cell a key goes to from another; an arrow stops at the edge of the grid. */
function destination(key: string, from: number): number | undefined {
  if (key === 'Home') return 0
  if (key === 'End') return cells.length - 1
  const step = STEPS[key]
  if (!step) return undefined
  const row = clamp(Math.floor(from / COLUMNS) + step[0], 0, COLUMNS - 1)
  return row * COLUMNS + clamp((from % COLUMNS) + step[1], 0, COLUMNS - 1)
}

function navigate(event: KeyboardEvent, from: number) {
  const next = destination(event.code, from)
  if (next === undefined) return
  event.preventDefault()
  event.stopPropagation()
  buttons.value?.[next]?.focus()
}
</script>

<template>
  <div role="group" data-slot="alignment" :aria-label="label" :class="classes.off.grid">
    <button
      v-for="({ active, counter, label: place, primary }, index) in cells"
      :key="`${primary}-${counter}`"
      ref="buttons"
      type="button"
      data-slot="cell"
      :data-active="active || undefined"
      :aria-label="place"
      :aria-pressed="active"
      :tabindex="index === tabStop ? 0 : -1"
      :class="active ? classes.on.cell : classes.off.cell"
      @click="emit('select', primary, counter)"
      @focus="focused = index"
      @keydown="navigate($event, index)"
    >
      <span :class="classes.off.dot" />
    </button>
  </div>
</template>
