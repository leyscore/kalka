<script setup lang="ts">
import type { ComponentBinding } from '@kalka/vue'
import { usePanelMessages } from '@kalka/vue'

import { sceneLayerIcon } from '@/app/editor/icons/layers'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'

const { binding, disabled } = defineProps<{ binding: ComponentBinding; disabled?: boolean }>()
defineEmits<{ select: [id: string]; unbind: [binding: ComponentBinding] }>()
const panels = usePanelMessages()
</script>

<template>
  <div class="flex items-center gap-1" :data-node-id="binding.nodeId">
    <AppButton
      size="xs"
      variant="ghost"
      class="min-w-0 flex-1 justify-start"
      :aria-label="binding.variantName ? `${binding.variantName}: ${binding.name}` : binding.name"
      @click="$emit('select', binding.nodeId)"
    >
      <component :is="sceneLayerIcon(binding.node)" class="size-3.5 shrink-0" aria-hidden="true" />
      <span class="min-w-0 truncate text-left"
        >{{ binding.variantName ? `${binding.variantName} / ` : '' }}{{ binding.name }}</span
      >
    </AppButton>
    <IconButton
      :label="`${panels.detachComponentProperty}: ${binding.variantName ? `${binding.variantName}: ` : ''}${binding.name}`"
      :disabled="disabled"
      @click="$emit('unbind', binding)"
    >
      <icon-hugeicons-unlink-01 class="size-3.5" />
    </IconButton>
  </div>
</template>
