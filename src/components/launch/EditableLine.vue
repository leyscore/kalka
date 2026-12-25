<script setup lang="ts">
import { launchPreviewTheme } from '@/theme/launch'

/** Words of a preview that are written right where they show. */
const text = defineModel<string>({ required: true })
const { label, look } = defineProps<{ label: string; look: 'title' | 'text' }>()
const emit = defineEmits<{ change: [] }>()
const ui = launchPreviewTheme()

/** Enter is done with it, as these are never of several paragraphs. */
function finish(event: KeyboardEvent) {
  if (event.isComposing) return
  event.preventDefault()
  if (event.target instanceof HTMLElement) event.target.blur()
}
</script>

<template>
  <textarea
    v-model="text"
    rows="1"
    :aria-label="label"
    :class="ui.editable({ look })"
    @change="emit('change')"
    @keydown.enter="finish"
  />
</template>
