<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import SettingsFlyout from '@/components/properties/panel/SettingsFlyout.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import AppCheckbox from '@/components/ui/toggle/AppCheckbox.vue'

import type { NestedInstance } from './nested-instance'

/** A card beside the section where nested instances are ticked to expose their properties. */
const { disabled, instances } = defineProps<{ instances: NestedInstance[]; disabled?: boolean }>()
const emit = defineEmits<{ expose: [id: string, exposed: boolean] }>()
defineSlots<{ default(): unknown }>()

const open = defineModel<boolean>('open', { required: true })
const { panels } = useI18n()
</script>

<template>
  <SettingsFlyout v-model:open="open" :heading="panels.nestedInstances" width="w-60">
    <template #anchor><slot /></template>
    <div class="flex max-h-72 flex-col gap-0.5 overflow-y-auto p-1.5">
      <Tip
        v-for="{ available, exposed, id, name } in instances"
        :key="id"
        :disabled="available"
        :label="panels.nothingToExpose"
      >
        <label
          :data-disabled="!available || undefined"
          class="flex h-7 items-center gap-2 rounded px-1.5 text-xs text-surface hover:bg-hover data-[disabled]:text-muted data-[disabled]:hover:bg-transparent"
        >
          <AppCheckbox
            :ariaLabel="name"
            :disabled="disabled || !available"
            :model-value="exposed"
            @update:model-value="(ticked) => emit('expose', id, ticked)"
          />
          <icon-hugeicons-component class="size-3.5 shrink-0 text-component" />
          <span class="truncate">{{ name }}</span>
        </label>
      </Tip>
    </div>
  </SettingsFlyout>
</template>
