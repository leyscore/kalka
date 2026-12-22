<script setup lang="ts">
import { ref, watch } from 'vue'

import AppInput from '@/components/ui/input/AppInput.vue'

/**
 * A panel field that keeps what is being typed to itself until Enter or leaving the field, then
 * offers it to `accept`. Answering `false` puts the stored value back.
 */
const {
  accept,
  label,
  leaveOnEnter = false,
  value
} = defineProps<{
  value: string
  /** The field's accessible name. */
  label: string
  accept: (entry: string) => boolean
  /** Enter also takes focus out of the field, as a rename does. */
  leaveOnEnter?: boolean
}>()

const entry = ref<string | number>(value)
const restore = () => {
  entry.value = value
}
watch(() => value, restore)

function offer() {
  if (!accept(String(entry.value))) restore()
}

function onEnter(event: KeyboardEvent) {
  // Leaving the field reports the change by itself.
  if (leaveOnEnter && event.currentTarget instanceof HTMLInputElement) event.currentTarget.blur()
  else offer()
}
</script>

<template>
  <AppInput
    v-model="entry"
    size="sm"
    tone="panel"
    :aria-label="label"
    @change="offer"
    @enter="onEnter"
  />
</template>
