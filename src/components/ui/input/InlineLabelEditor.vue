<script setup lang="ts">
import { useDevicePixelRatio } from '@vueuse/core'
import { computed, nextTick, useTemplateRef, watch } from 'vue'

import { SECTION_TITLE_FONT_FAMILY } from '@kalka/core/constants'

/**
 * Renames a label in place on the canvas, set in the same type as the label so the text does
 * not jump when editing starts. A hidden copy of the text sizes the field as it grows.
 */
const props = withDefaults(
  defineProps<{
    modelValue: string
    /** The field's accessible name. */
    label: string
    /** A section title's pill, or a frame's plain name above it. */
    variant?: 'section' | 'name'
  }>(),
  { variant: 'section' }
)
const emit = defineEmits<{ 'update:modelValue': [value: string]; commit: []; cancel: [] }>()

/** The canvas sets section titles in 11px semibold with 6px padding, names in 11px regular. */
const TYPE = {
  section: 'px-1.5 text-[11px] font-semibold leading-6',
  name: 'px-0.5 text-[11px] font-normal leading-[18px]'
} as const

const { pixelRatio } = useDevicePixelRatio()
/**
 * Section titles use the canvas's title face. The canvas centers a title on its measured
 * paragraph and the page on the font's line box, so the page's text sits one device pixel
 * higher; the nudge puts it back. Names use the page's Inter and need nothing.
 */
const face = computed(() =>
  props.variant === 'section'
    ? {
        fontFamily: `'${SECTION_TITLE_FONT_FAMILY}', Inter, sans-serif`,
        transform: `translateY(${1 / pixelRatio.value}px)`
      }
    : undefined
)

const field = useTemplateRef<HTMLInputElement>('field')
// Editing starts with the whole label selected, as renaming a file does.
watch(
  field,
  (input) => {
    if (!input) return
    void nextTick(() => {
      input.focus()
      input.select()
    })
  },
  { immediate: true }
)

function typed(event: Event) {
  if (event.target instanceof HTMLInputElement) emit('update:modelValue', event.target.value)
}
</script>

<template>
  <div class="grid h-full">
    <span
      aria-hidden="true"
      class="invisible col-start-1 row-start-1 h-full whitespace-pre"
      :class="TYPE[props.variant]"
      :style="face"
      >{{ props.modelValue || ' ' }}</span
    >
    <input
      ref="field"
      :value="props.modelValue"
      :aria-label="props.label"
      class="col-start-1 row-start-1 h-full w-0 min-w-full bg-transparent outline-none"
      :class="TYPE[props.variant]"
      :style="face"
      @input="typed"
      @keydown.enter.prevent="emit('commit')"
      @keydown.escape.prevent="emit('cancel')"
      @blur="emit('commit')"
    />
  </div>
</template>
