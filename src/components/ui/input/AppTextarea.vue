<script setup lang="ts">
import { tv } from 'tailwind-variants'

import theme from '@/theme/input/textarea'

/** A few lines of free text, such as a description or a prompt; it does not grow by itself. */
const text = defineModel<string>({ default: '' })
const props = withDefaults(defineProps<{ rows?: number; disabled?: boolean }>(), {
  rows: 3,
  disabled: false
})
const area = tv(theme)()
</script>

<template>
  <textarea v-model="text" :rows="props.rows" :disabled="props.disabled" :class="area" />
</template>
