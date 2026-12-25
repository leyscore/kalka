<script setup lang="ts">
import { useToolMessages, type ArrowLabelEdit } from '@kalka/vue'

import CanvasField from '@/components/canvas/CanvasField.vue'
import InlineLabelEditor from '@/components/ui/input/InlineLabelEditor.vue'

/** Names an arrow between two screens, in a field laid over the middle of the arrow. */
const { edit, canvas } = defineProps<{ edit: ArrowLabelEdit | null; canvas: HTMLElement | null }>()
const emit = defineEmits<{ update: [value: string]; commit: []; cancel: [] }>()

const messages = useToolMessages()
/** Half the height of the field, which lays it over the point it stands on. */
const HALF_HEIGHT = 12
</script>

<template>
  <CanvasField
    align="center"
    data-test-id="arrow-label-editor"
    class="z-50 h-6 min-w-20 rounded-md bg-panel text-surface shadow-sm ring-1 ring-accent"
    :canvas
    :anchor="edit?.at ?? null"
    :above="-HALF_HEIGHT"
    @escape-key-down.prevent="emit('cancel')"
    @pointer-down-outside="emit('commit')"
  >
    <InlineLabelEditor
      v-if="edit"
      :label="messages.arrowLabel"
      :model-value="edit.value"
      @update:model-value="(value) => emit('update', value)"
      @cancel="emit('cancel')"
      @commit="emit('commit')"
    />
  </CanvasField>
</template>
