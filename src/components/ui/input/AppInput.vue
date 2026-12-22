<script setup lang="ts">
import { Primitive } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, normalizeClass, useSlots, useTemplateRef, type HTMLAttributes } from 'vue'

import type { ControlSize } from '@/theme/control'
import theme, { inputAdornment } from '@/theme/input/input'

import { useFocusOnShow } from './useFocusOnShow'

/**
 * A one-line text or number field. With a `leading` or `trailing` slot it is wrapped so an icon
 * or button can sit inside its edge; `class` then styles the wrapper, otherwise the field.
 */
defineOptions({ inheritAttrs: false })
const {
  density = 'compact',
  size = 'md',
  state = 'idle',
  tone = 'default',
  type = 'text',
  ariaLabel,
  autofocus,
  class: className,
  disabled,
  id,
  max,
  min,
  placeholder,
  readonly,
  step,
  ui
} = defineProps<{
  id?: string
  type?: 'text' | 'password' | 'number' | 'search' | 'url'
  placeholder?: string
  ariaLabel?: string
  readonly?: boolean
  disabled?: boolean
  /** Takes the keyboard each time the field appears. */
  autofocus?: boolean
  min?: number
  max?: number
  step?: number
  tone?: 'default' | 'panel'
  size?: ControlSize
  /** `comfortable` is the tall field of forms that stand alone, such as onboarding. */
  density?: 'compact' | 'comfortable'
  /** `mixed` for a selection that disagrees, `bound` for a value held by a variable. */
  state?: 'idle' | 'mixed' | 'bound' | 'invalid'
  class?: HTMLAttributes['class']
  ui?: { root?: string; input?: string; leading?: string; trailing?: string }
}>()
const value = defineModel<string | number>({ required: true })
const emit = defineEmits<{
  change: []
  enter: [event: KeyboardEvent]
  focus: [event: FocusEvent]
  paste: [event: ClipboardEvent]
  copy: [event: ClipboardEvent]
  cut: [event: ClipboardEvent]
}>()

const input = useTemplateRef<HTMLInputElement>('input')
useFocusOnShow(input, () => autofocus)
defineExpose({
  focus: (options?: FocusOptions) => input.value?.focus(options),
  select: () => input.value?.select(),
  blur: () => input.value?.blur()
})

const slots = useSlots()
const field = tv(theme)
const adorned = () => Boolean(slots.leading || slots.trailing)
// Read at render, not cached: whether a slot is filled is not reactive.
function fieldClass() {
  return field({
    tone: tone,
    size: size,
    state: state,
    density: density,
    // The adornment padding comes before the instance's own classes, which may override it.
    class: [
      adorned() ? '' : normalizeClass(className),
      slots.leading && 'pl-10',
      slots.trailing && 'pr-10 [&::-webkit-search-cancel-button]:appearance-none',
      ui?.input
    ]
  })
}
const wrapperClass = computed(() => [inputAdornment.root, className, ui?.root])
</script>

<template>
  <Primitive :as-child="!adorned()" :class="adorned() ? wrapperClass : undefined">
    <span v-if="$slots.leading" data-slot="leading" :class="[inputAdornment.leading, ui?.leading]">
      <slot name="leading" />
    </span>
    <input
      ref="input"
      v-bind="$attrs"
      :id="id"
      v-model="value"
      :type="type"
      :placeholder="placeholder"
      :aria-label="ariaLabel"
      :readonly="readonly"
      :disabled="disabled"
      :min="min"
      :max="max"
      :step="step"
      :class="fieldClass()"
      @change="emit('change')"
      @keydown.enter="emit('enter', $event)"
      @focus="emit('focus', $event)"
      @paste="emit('paste', $event)"
      @copy="emit('copy', $event)"
      @cut="emit('cut', $event)"
    />
    <span
      v-if="$slots.trailing"
      data-slot="trailing"
      :class="[inputAdornment.trailing, ui?.trailing]"
    >
      <slot name="trailing" />
    </span>
  </Primitive>
</template>
