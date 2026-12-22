<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import PanelItemRow from '@/components/ui/panel/PanelItemRow.vue'

/** One paint or effect of a style, which can be hidden or removed. */
const { visible, removeLabel } = defineProps<{ visible: boolean; removeLabel: string }>()
const emit = defineEmits<{ toggle: []; remove: [] }>()
const { panels } = useI18n()
</script>

<template>
  <PanelItemRow :ui="{ content: visible ? '' : 'opacity-50' }">
    <slot />
    <template #rail>
      <IconButton :label="panels.toggleVisibility" :active="!visible" @click="emit('toggle')">
        <icon-hugeicons-eye v-if="visible" class="size-3.5" />
        <icon-hugeicons-eye-off v-else class="size-3.5" />
      </IconButton>
      <IconButton :label="removeLabel" @click="emit('remove')">
        <icon-hugeicons-minus class="size-3.5" />
      </IconButton>
    </template>
  </PanelItemRow>
</template>
