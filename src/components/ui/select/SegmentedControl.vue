<script lang="ts">
import type { ThemeUI } from '@/components/ui/styles'
import type { SegmentedControlTheme } from '@/theme/select/segmented-control'

export type SegmentedControlUI = ThemeUI<SegmentedControlTheme>
</script>

<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed, shallowRef, useTemplateRef, type VNode } from 'vue'

import { SegmentedControlItem, SegmentedControlRoot } from '@kalka/vue'

import { useGlide } from '@/components/ui/motion/useGlide'
import { useSlotClasses } from '@/components/ui/styles'
import { glidePills } from '@/theme/motion/glide'
import theme from '@/theme/select/segmented-control'

interface Segment {
  value: string
  /** Its text, and its accessible name when an icon is drawn instead. */
  label: string
  disabled?: boolean
}

/** A few choices side by side, one of them on. */
const { size, options, preview, ui } = defineProps<{
  options: readonly Segment[]
  /** Names the group of choices. */
  label?: string
  /**
   * Tries an option out on the canvas while the pointer is over it, and is called with `null`
   * when the pointer leaves or an option is chosen.
   */
  preview?: (value: string | null) => void
  size?: keyof SegmentedControlTheme['variants']['size']
  ui?: SegmentedControlUI
}>()
defineSlots<{
  /** Draws an option in place of its label, such as an icon. */
  option?(props: { option: Segment; selected: boolean }): VNode[]
}>()
const value = defineModel<string>({ required: true })
/** Every choice, even one a preview already put in the model. */
const emit = defineEmits<{ change: [value: string] }>()

const segmented = tv(theme)
const classes = useSlotClasses(
  () => segmented({ size: size }),
  () => ui
)

// A pill slides from the chosen segment to the next choice.
const root = useTemplateRef<{ $el: HTMLElement }>('root')
useGlide(
  computed(() => root.value?.$el ?? null),
  { items: '[data-state]', active: '[data-state="on"]', pillClass: glidePills.segment }
)

/**
 * The value when the pointer came in. A preview writes the hovered segment into the model; the
 * control keeps showing this one meanwhile, and choosing the hovered segment is still a change.
 */
const valueBeforePreview = shallowRef<string>()
const shown = computed(() => valueBeforePreview.value ?? value.value)

function tryOut(option: Segment) {
  if (!preview || option.disabled) return
  valueBeforePreview.value ??= value.value
  preview(option.value)
}

function endPreview() {
  if (valueBeforePreview.value === undefined) return
  valueBeforePreview.value = undefined
  preview?.(null)
}

function choose(picked: string | string[] | undefined) {
  if (typeof picked !== 'string') return
  endPreview()
  value.value = picked
  emit('change', picked)
}
</script>

<template>
  <SegmentedControlRoot
    ref="root"
    :aria-label="label"
    :class="classes.root"
    :model-value="shown"
    @pointerleave="endPreview"
    @update:model-value="choose"
  >
    <SegmentedControlItem
      v-for="option in options"
      v-slot="{ selected }"
      :key="option.value"
      :class="classes.item"
      :aria-label="option.label"
      :value="option.value"
      :disabled="option.disabled"
      @pointerenter="tryOut(option)"
    >
      <slot name="option" :selected="selected" :option="option">
        <span class="truncate">{{ option.label }}</span>
      </slot>
    </SegmentedControlItem>
  </SegmentedControlRoot>
</template>
