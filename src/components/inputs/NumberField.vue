<script lang="ts">
import type { VNode } from 'vue'

import type { NumberExpressionError, NumberFieldEditPolicy, NumberFieldSlotProps } from '@kalka/vue'

import type { ThemeUI } from '@/components/ui/styles'
import type { NumberFieldTheme } from '@/theme/input/number-field'

export type NumberFieldUI = ThemeUI<NumberFieldTheme>

/** What a value may be, and how far it moves with an arrow key or a pixel of a drag. */
interface NumberFieldRange {
  sensitivity?: number
  step?: number
  min?: number
  max?: number
}

/** What stands around the number. */
interface NumberFieldWords {
  /** A letter such as W, in place of the `icon` slot, and a name to read beside it. */
  icon?: string
  label?: string
  /** The unit after the number. */
  suffix?: string
  /** Shown for layers that differ, `Mixed` when left out. */
  placeholder?: string
}

/** How the field stands with the variable that may give its value. */
interface NumberFieldBinding {
  bound?: boolean
  /** Whether typing changes the variable or lets go of it. */
  editPolicy?: NumberFieldEditPolicy
  /** Takes both from the bindable value around the field, which it does unless told not to. */
  inheritBinding?: boolean
}

export interface NumberFieldProps extends NumberFieldRange, NumberFieldWords, NumberFieldBinding {
  /** A symbol stands for layers that differ. */
  modelValue: number | symbol
  disabled?: boolean
  ui?: NumberFieldUI
}

/** Draws the value itself, in the state the field is in. */
type Reading = (props: NumberFieldSlotProps & { value: string }) => VNode[]

export interface NumberFieldSlots {
  display?: Reading
  bound?: Reading
  icon?: () => VNode[]
  suffix?: () => VNode[]
}
</script>

<script setup lang="ts">
import { useEmitAsProps } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, useAttrs } from 'vue'

import { NumberFieldInput, NumberFieldRoot, NumberFieldValue, useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import NumberFieldReading from '@/components/inputs/NumberFieldReading.vue'
import { useSlotClasses } from '@/components/ui/styles'
import theme from '@/theme/input/number-field'

/**
 * A property's number in the panels: dragged sideways to change it, clicked to type it, and
 * `Mixed` for layers that differ. It tells the editor while it has the keyboard.
 */
defineOptions({ inheritAttrs: false })

const {
  modelValue,
  min,
  max,
  step,
  sensitivity,
  disabled,
  bound,
  editPolicy,
  inheritBinding = true,
  placeholder,
  icon,
  label,
  suffix,
  ui
} = defineProps<NumberFieldProps>()
const emit = defineEmits<{
  'update:modelValue': [value: number]
  'editing-change': [editing: boolean]
  commit: [value: number, previous: number]
  cancel: []
  invalid: [expression: string, reason: NumberExpressionError]
  'detach-request': [source: 'edit' | 'scrub' | 'step']
}>()
const slots = defineSlots<NumberFieldSlots>()
const attrs = useAttrs()

const editor = useEditorStore()
const { panels } = useI18n()

/** What the headless field takes as is; it reports back under this field's own event names. */
const field = computed(() => {
  const range = { min, max, step, sensitivity }
  const binding = { bound, editPolicy, inheritBinding }
  return {
    ...range,
    ...binding,
    modelValue,
    disabled,
    placeholder: placeholder ?? panels.value.mixed
  }
})
const reports = useEmitAsProps(emit)

const name = computed(() => {
  const given = attrs['aria-label']
  return typeof given === 'string' ? given : (label ?? icon)
})

const classes = useSlotClasses(
  () => tv(theme)({ suffix: slots.suffix !== undefined }),
  () => ui,
  () => ({ slot: 'root', class: attrs.class })
)

/** A press anywhere on the field starts a drag, but for the buttons in its slots. */
function press(event: PointerEvent, { editing, actions }: NumberFieldSlotProps) {
  const onButton = event.target instanceof Element && event.target.closest('button') !== null
  if (!editing && !onButton) actions.startScrub(event)
}
</script>

<template>
  <NumberFieldRoot
    v-slot="root"
    v-bind="{ ...field, ...reports }"
    :aria-label="name"
    @editing-change="editor.state.numberFieldFocused = $event"
  >
    <div
      v-bind="{ ...attrs, ...root.attrs }"
      data-slot="root"
      :class="classes.root"
      @pointerdown="press($event, root)"
    >
      <!-- What a bound value is bound to takes the prefix's place until it is typed over. -->
      <span v-if="root.editing || !root.bound || !slots.bound" :class="classes.leading">
        <slot name="icon">
          <span v-if="icon" class="text-xs leading-none">{{ icon }}</span>
        </slot>
        <span v-if="label" class="text-xs leading-none">{{ label }}</span>
      </span>

      <NumberFieldInput :class="classes.field" />
      <NumberFieldValue v-slot="display" :class="classes.display">
        <slot name="display" v-bind="display">
          <slot v-if="display.bound" name="bound" v-bind="display">
            <NumberFieldReading :value="display.value" :unit="suffix" :classes />
          </slot>
          <span v-else-if="display.isMixed" :class="classes.mixed">{{ display.placeholder }}</span>
          <NumberFieldReading v-else :value="display.value" :unit="suffix" :classes />
        </slot>
      </NumberFieldValue>

      <span v-if="root.editing && suffix" :class="classes.suffix">{{ suffix }}</span>
      <span v-if="slots.suffix" data-slot="trailing" :class="classes.trailing">
        <slot name="suffix" />
      </span>
    </div>
  </NumberFieldRoot>
</template>
