<script lang="ts">
import type { VNode } from 'vue'

import type { ThemeUI } from '@/components/ui/styles'
import type { SegmentedControlTheme } from '@/theme/select/segmented-control'

export interface SegmentedControlOption {
  value: string
  label: string
  disabled?: boolean
}

export type SegmentedControlUI = ThemeUI<SegmentedControlTheme>

export interface SegmentedControlProps {
  options: SegmentedControlOption[]
  label?: string
  size?: keyof SegmentedControlTheme['variants']['size']
  ui?: SegmentedControlUI
  /**
   * Tries an option out on the canvas while the pointer is over it, and is called with `null`
   * when the pointer leaves or an option is chosen.
   */
  preview?: (value: string | null) => void
}

export interface SegmentedControlSlots {
  option?(props: { option: SegmentedControlOption; selected: boolean }): VNode[]
}
</script>

<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed, shallowRef, useTemplateRef } from 'vue'

import { SegmentedControlItem, SegmentedControlRoot } from '@kalka/vue'

import { useGlide } from '@/components/ui/motion/useGlide'
import { useSlotClasses } from '@/components/ui/styles'
import { glidePills } from '@/theme/motion/glide'
import theme from '@/theme/select/segmented-control'

const props = withDefaults(defineProps<SegmentedControlProps>(), { size: 'sm' })
defineSlots<SegmentedControlSlots>()
const value = defineModel<string>({ required: true })
const emit = defineEmits<{ change: [value: string] }>()

const segmented = tv(theme)
const classes = useSlotClasses(() => segmented({ size: props.size }), () => props.ui)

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

function tryOut(option: SegmentedControlOption) {
  if (!props.preview || option.disabled) return
  valueBeforePreview.value ??= value.value
  props.preview(option.value)
}

function endPreview() {
  if (valueBeforePreview.value === undefined) return
  valueBeforePreview.value = undefined
  props.preview?.(null)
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
    :model-value="shown"
    :aria-label="props.label"
    :class="classes.root"
    @update:model-value="choose"
    @pointerleave="endPreview"
  >
    <SegmentedControlItem
      v-for="option in props.options"
      :key="option.value"
      v-slot="{ selected }"
      :value="option.value"
      :aria-label="option.label"
      :disabled="option.disabled"
      :class="classes.item"
      @pointerenter="tryOut(option)"
    >
      <slot name="option" :option="option" :selected="selected">
        <span class="truncate">{{ option.label }}</span>
      </slot>
    </SegmentedControlItem>
  </SegmentedControlRoot>
</template>
