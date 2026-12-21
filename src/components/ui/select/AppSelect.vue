<script setup lang="ts" generic="T extends string | number">
import {
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectPortal,
  SelectRoot,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectTrigger,
  SelectValue,
  SelectViewport
} from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, shallowRef } from 'vue'

import { useRetainedPopup } from '@kalka/vue'

import { useSlotClasses, type ThemeUI } from '@/components/ui/styles'
import theme, { type AppSelectTheme } from '@/theme/select/app'

defineOptions({ inheritAttrs: false })
const props = defineProps<{
  modelValue: T
  options: { value: T; label: string; disabled?: boolean }[]
  /** The trigger's accessible name. */
  label?: string
  placeholder?: string
  /** Shown in the trigger in place of the chosen option, such as a summary of what it sets. */
  displayLabel?: string
  ui?: ThemeUI<AppSelectTheme>
  /**
   * Tries an option out on the canvas while it is hovered or focused in the open list, and is
   * called with `null` when the list closes or a choice is made, so a preview never outlives it.
   */
  preview?: (value: T | null) => void
}>()
/** Sent for every choice, even one a preview already put in `modelValue`. */
const emit = defineEmits<{ 'update:modelValue': [value: T] }>()

const classes = useSlotClasses(tv(theme), () => props.ui)
const { open, portalActive } = useRetainedPopup()

/**
 * The document's value when the list opened. A preview writes the hovered option into
 * `modelValue`; the check mark stays on this one meanwhile, and picking the hovered option
 * still counts as a change.
 */
const valueAtOpen = shallowRef<T>()
const shown = computed(() =>
  open.value && props.preview && valueAtOpen.value !== undefined
    ? valueAtOpen.value
    : props.modelValue
)
const shownLabel = computed(
  () => props.options.find((option) => option.value === shown.value)?.label
)

function toggle(opening: boolean) {
  if (opening) valueAtOpen.value = props.modelValue
  else props.preview?.(null)
  open.value = opening
}

/** The preview ends before the choice, so the change starts from the document's own value. */
function choose(value: T) {
  props.preview?.(null)
  emit('update:modelValue', value)
}

function tryOut(option: { value: T; disabled?: boolean }) {
  if (!option.disabled) props.preview?.(option.value)
}
</script>

<template>
  <SelectRoot :model-value="shown" :open="open" @update:model-value="choose" @update:open="toggle">
    <SelectTrigger v-if="$slots.trigger" as-child v-bind="$attrs" :aria-label="props.label">
      <slot name="trigger" />
    </SelectTrigger>
    <SelectTrigger v-else v-bind="$attrs" :aria-label="props.label" :class="classes.trigger">
      <SelectValue :placeholder="props.placeholder" :class="classes.value">
        {{ props.displayLabel ?? shownLabel ?? props.placeholder }}
      </SelectValue>
      <icon-hugeicons-chevron-down class="ml-1 size-3 shrink-0 text-muted" />
    </SelectTrigger>
    <SelectPortal v-if="portalActive">
      <SelectContent position="popper" :side-offset="2" :class="classes.content">
        <SelectScrollUpButton class="flex items-center justify-center py-0.5 text-muted">
          <icon-hugeicons-chevron-up class="size-3.5" />
        </SelectScrollUpButton>
        <SelectViewport :class="classes.viewport">
          <SelectItem
            v-for="option in props.options"
            :key="String(option.value)"
            :value="option.value"
            :disabled="option.disabled"
            :class="classes.item"
            @pointerenter="tryOut(option)"
            @focus="tryOut(option)"
          >
            <SelectItemIndicator :class="classes.indicator">
              <icon-hugeicons-check class="size-3 text-primary" />
            </SelectItemIndicator>
            <SelectItemText>{{ option.label }}</SelectItemText>
            <slot name="option-end" :option="option" />
          </SelectItem>
        </SelectViewport>
        <SelectScrollDownButton class="flex items-center justify-center py-0.5 text-muted">
          <icon-hugeicons-chevron-down class="size-3.5" />
        </SelectScrollDownButton>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>
