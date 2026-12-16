<script setup lang="ts">
import { useProjectMessages } from '@kalka/vue'

import { projectPanel } from '@/theme/panel/project'

/** Says what was just removed from a block, with the button that puts it back. */
const { text } = defineProps<{ text: string }>()
const emit = defineEmits<{ undo: [] }>()

const m = useProjectMessages()
const styles = projectPanel()
</script>

<template>
  <div role="status" :class="styles.undo()" data-test-id="project-undo">
    <span :class="styles.undoText()">{{ text }}</span>
    <button type="button" :class="styles.pill()" @click="emit('undo')">
      <icon-hugeicons-undo-02 class="size-3" />
      {{ m.undo }}
    </button>
  </div>
</template>
