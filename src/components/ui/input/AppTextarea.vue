<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { useTemplateRef } from 'vue'

import theme from '@/theme/input/textarea'

import { useFocusOnShow } from './useFocusOnShow'

/** A few lines of free text, such as a description or a prompt; it does not grow by itself. */
const text = defineModel<string>({ default: '' })
const {
  autofocus = false,
  disabled = false,
  rows = 3
} = defineProps<{
  rows?: number
  disabled?: boolean
  /** Takes the keyboard each time it appears, such as the first field of a dialog. */
  autofocus?: boolean
}>()
const area = tv(theme)()
useFocusOnShow(useTemplateRef<HTMLTextAreaElement>('field'), () => autofocus)
</script>

<template>
  <textarea ref="field" v-model="text" :rows="rows" :disabled="disabled" :class="area" />
</template>
