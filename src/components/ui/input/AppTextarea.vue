<script setup lang="ts">
import { tv } from 'tailwind-variants'

import theme from '@/theme/input/textarea'

/** A few lines of free text, such as a description or a prompt; it does not grow by itself. */
const text = defineModel<string>({ default: '' })
const { disabled = false, rows = 3 } = defineProps<{ rows?: number; disabled?: boolean }>()
const area = tv(theme)()
</script>

<template>
  <textarea v-model="text" :rows="rows" :disabled="disabled" :class="area" />
</template>
