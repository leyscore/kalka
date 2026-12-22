<script setup lang="ts">
import type { useComponentProperties } from '@kalka/vue'

import ComponentPropertyControl from './ComponentPropertyControl.vue'

/** An instance's properties, name on the left and control on the right. */
const { edits } = defineProps<{ edits: ReturnType<typeof useComponentProperties> }>()
</script>

<template>
  <div
    v-for="control in edits.controls.value"
    :key="control.id"
    class="grid min-h-7 grid-cols-[minmax(0,5.5rem)_minmax(0,1fr)] items-center gap-2"
  >
    <span class="truncate text-xs text-muted">{{ control.name }}</span>
    <ComponentPropertyControl
      :control="control"
      @flush="edits.flush"
      @set="edits.setValue"
      @text="edits.setTextValue"
    />
  </div>
</template>
