<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { useId } from 'vue'

import { useSlotClasses, type ThemeUI } from '@/components/ui/styles'
import theme from '@/theme/toggle/checkbox-card'

import AppCheckbox from './AppCheckbox.vue'

/**
 * A choice drawn as a card: clicking anywhere on it ticks the box, the label names the box and
 * the description explains it to assistive technology.
 */
const { description, disabled, label, ui } = defineProps<{
  label: string
  description?: string
  disabled?: boolean
  ui?: ThemeUI<typeof theme>
}>()
const checked = defineModel<boolean>({ required: true })

const card = tv(theme)
const classes = useSlotClasses(card, () => ui)
const base = useId()
const labelId = `${base}-label`
const descriptionId = `${base}-description`
</script>

<template>
  <!-- The card is the control, so a disabled box greys out its text too. -->
  <label data-slot="checkbox-card" :aria-disabled="disabled || undefined" :class="classes.root">
    <AppCheckbox
      v-model="checked"
      :disabled="disabled"
      :ariaLabelledby="labelId"
      :ariaDescribedby="description ? descriptionId : undefined"
    />
    <slot name="icon" />
    <span :class="classes.text">
      <span :id="labelId" :class="classes.label">{{ label }}</span>
      <span v-if="description" :id="descriptionId" :class="classes.description">
        {{ description }}
      </span>
    </span>
  </label>
</template>
