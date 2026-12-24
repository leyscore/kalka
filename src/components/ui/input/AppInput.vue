<script setup lang="ts">
import { Primitive } from 'reka-ui'
import { tv } from 'tailwind-variants'
import {
  computed,
  normalizeClass,
  useSlots,
  useTemplateRef,
  type HTMLAttributes,
  type InputHTMLAttributes
} from 'vue'

import type { ControlSize } from '@/theme/control'
import theme, { inputAdornment } from '@/theme/input/input'

import { useFocusOnShow } from './useFocusOnShow'

/** What the browser's own field takes; these reach it with the other attributes. */
type NativeInput = Pick<
  InputHTMLAttributes,
  | 'disabled'
  | 'id'
  | 'max'
  | 'min'
  | 'placeholder'
  | 'readonly'
  | 'step'
  | 'onBlur'
  | 'onChange'
  | 'onCopy'
  | 'onCut'
  | 'onFocus'
  | 'onPaste'
> & {
  type?: 'text' | 'search' | 'url' | 'password' | 'number'
  /** The field's accessible name, where no visible label names it. */
  ariaLabel?: string
}

/**
 * A one-line text or number field, used like the browser's own: its attributes and events are
 * those of an `<input>`. With a `leading` or `trailing` slot it is wrapped so an icon or button
 * can sit inside its edge; `class` then styles the wrapper, otherwise the field.
 */
defineOptions({ inheritAttrs: false })
const {
  density = 'compact',
  size = 'md',
  state = 'idle',
  tone = 'default',
  autofocus,
  class: className,
  ui
} = defineProps<
  {
    /** `mixed` for a selection that disagrees, `bound` for a value held by a variable. */
    state?: 'idle' | 'mixed' | 'bound' | 'invalid'
    /** `comfortable` is the tall field of forms that stand alone, such as onboarding. */
    density?: 'compact' | 'comfortable'
    size?: ControlSize
    tone?: 'default' | 'panel'
    /** Takes the keyboard each time the field appears. */
    autofocus?: boolean
    class?: HTMLAttributes['class']
    ui?: Partial<Record<'root' | 'input' | keyof typeof inputAdornment, string>>
  } & /* @vue-ignore */ NativeInput
>()
const value = defineModel<string | number>({ required: true })
const emit = defineEmits<{ enter: [event: KeyboardEvent] }>()

const input = useTemplateRef<HTMLInputElement>('input')
useFocusOnShow(input, () => autofocus)
defineExpose({
  blur: () => input.value?.blur(),
  focus: (options?: FocusOptions) => input.value?.focus(options),
  select: () => input.value?.select()
})

const slots = useSlots()
const field = tv(theme)
const adorned = () => Boolean(slots.leading || slots.trailing)
// Read at render, not cached: whether a slot is filled is not reactive.
function fieldClass() {
  return field({
    density,
    size,
    state,
    tone,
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
      v-model="value"
      type="text"
      v-bind="$attrs"
      :class="fieldClass()"
      @keydown.enter="emit('enter', $event)"
    />
    <span
      v-if="$slots.trailing"
      :class="[inputAdornment.trailing, ui?.trailing]"
      data-slot="trailing"
    >
      <slot name="trailing" />
    </span>
  </Primitive>
</template>
