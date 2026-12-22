<script setup lang="ts">
import { useEditorCommands } from '@kalka/vue'

import BooleanOperationsControl from '@/components/properties/BooleanOperationsControl.vue'
import IconButton from '@/components/ui/button/IconButton.vue'

/** What the header offers on the selection as a whole: combining its shapes, and masking. */
const { showBooleanOperations = false } = defineProps<{ showBooleanOperations?: boolean }>()
const { getCommand, runCommand } = useEditorCommands()

const MASK = 'selection.toggleMask'
const mask = getCommand(MASK)
</script>

<template>
  <!-- The mask button keeps its place when booleans appear for several layers, so a click aimed at
  the boolean menu never lands on it. -->
  <div class="ml-auto flex items-center gap-1">
    <BooleanOperationsControl v-if="showBooleanOperations" />
    <IconButton
      data-test-id="selection-toggle-mask"
      :disabled="!mask.enabled.value"
      :label="mask.label"
      @click="runCommand(MASK)"
    >
      <icon-hugeicons-shapes class="size-3.5" />
    </IconButton>
  </div>
</template>
