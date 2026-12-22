<script setup lang="ts">
import { usePanelMessages } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'

import type { NestedInstance } from './nested-instance'

/** The nested instances whose properties the component exposes, each with a way to stop. */
const { disabled, instances } = defineProps<{ instances: NestedInstance[]; disabled?: boolean }>()
const emit = defineEmits<{ select: [id: string]; hide: [id: string] }>()
const panels = usePanelMessages()
</script>

<template>
  <div class="flex flex-col gap-0.5">
    <span class="text-[11px] text-muted">{{ panels.nestedInstances }}</span>
    <ul class="-mx-1.5 flex flex-col">
      <li
        v-for="{ id, name } in instances"
        :key="id"
        :data-exposed-instance="name"
        class="group/nested flex h-7 items-center gap-1.5 rounded px-1.5 text-xs hover:bg-hover"
      >
        <button
          type="button"
          class="flex min-w-0 flex-1 items-center gap-1.5 text-left"
          @click="emit('select', id)"
        >
          <icon-hugeicons-component class="size-3.5 shrink-0 text-component" />
          <span class="truncate text-surface">{{ name }}</span>
        </button>
        <IconButton
          class="opacity-0 group-hover/nested:opacity-100 focus-visible:opacity-100"
          :disabled="disabled"
          :label="panels.hideNestedInstance({ name })"
          @click="emit('hide', id)"
        >
          <icon-hugeicons-minus class="size-3.5" />
        </IconButton>
      </li>
    </ul>
  </div>
</template>
