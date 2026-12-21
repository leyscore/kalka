<script setup lang="ts">
import { useCollaborationMessages } from '@kalka/vue'

/** Prepare for developers, as the last way to share a file. */
const emit = defineEmits<{ open: [] }>()

const messages = useCollaborationMessages()
</script>

<template>
  <button
    type="button"
    class="mt-2 flex w-full items-center gap-2.5 rounded-xl bg-panel-field p-2.5 text-left outline-none hover:bg-panel-field-hover focus-visible:ring-1 focus-visible:ring-panel-focus"
    data-slot="handoff-entry"
    @click="emit('open')"
  >
    <icon-hugeicons-source-code class="size-3.5 shrink-0 text-muted" />
    <span class="flex min-w-0 flex-1 flex-col">
      <span class="text-xs font-medium text-surface">{{ messages.handoffEntry }}</span>
      <span class="text-[11px] text-muted">{{ messages.handoffEntryDescription }}</span>
    </span>
    <icon-hugeicons-arrow-right-01 class="size-3.5 shrink-0 text-muted" />
  </button>
</template>
