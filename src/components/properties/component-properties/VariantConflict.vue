<script setup lang="ts">
import { usePanelMessages } from '@kalka/vue'

/** Says that several variants share the same values, and selects them. */
const { count, values } = defineProps<{ count: number; values: string }>()
const emit = defineEmits<{ select: [] }>()
const panels = usePanelMessages()
</script>

<template>
  <div
    role="alert"
    class="flex items-start gap-1.5 rounded bg-issue-warning/10 px-2 py-1.5 text-[11px] leading-4 text-issue-warning"
  >
    <icon-hugeicons-triangle-alert aria-hidden="true" class="mt-0.5 size-3 shrink-0" />
    <span class="min-w-0 flex-1">{{ panels.variantsShareValues({ count, values }) }}</span>
    <button
      type="button"
      class="shrink-0 underline-offset-2 hover:underline"
      @click="emit('select')"
    >
      {{ panels.selectVariants }}
    </button>
  </div>
</template>
