<script setup lang="ts">
import { onMounted, ref, useTemplateRef } from 'vue'

import { cellInput } from '@/theme/tokens/list'

/**
 * Takes the place of a cell while it is edited. Enter and leaving the field keep what was typed,
 * Escape drops it. Keys and clicks stay here, or the list would move and select under it.
 */
const { value, label } = defineProps<{ value: string; label: string }>()
/** Sent once, with nothing when the edit was given up. */
const emit = defineEmits<{ done: [text?: string] }>()

const typed = ref(value)
const field = useTemplateRef('field')
let settled = false

onMounted(() => {
  field.value?.focus()
  field.value?.select()
})

function settle(text?: string) {
  if (settled) return
  // The list removes the field on `done`, which blurs it and would commit a second time.
  settled = true
  emit('done', text)
}
</script>

<template>
  <input
    ref="field"
    v-model="typed"
    :aria-label="label"
    :class="cellInput"
    data-test-id="variables-cell-input"
    @blur="settle(typed)"
    @keydown.stop
    @keydown.enter="settle(typed)"
    @keydown.esc="settle()"
    @pointerdown.stop
    @click.stop
    @dblclick.stop
  />
</template>
