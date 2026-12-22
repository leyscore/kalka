<script setup lang="ts">
import { computed } from 'vue'

import { usePanelMessages, type ComponentBinding } from '@kalka/vue'

import { sceneLayerIcon } from '@/app/editor/icons/layers'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'

/** A layer that follows the property: opens the layer, or unlinks it. */
const { binding, disabled } = defineProps<{ binding: ComponentBinding; disabled?: boolean }>()
const emit = defineEmits<{ select: [id: string]; unbind: [binding: ComponentBinding] }>()

const panels = usePanelMessages()
/** The layer's name after its variant's, as read aloud and as shown. */
const names = computed(() => {
  const { name, variantName } = binding
  return variantName
    ? { spoken: `${variantName}: ${name}`, shown: `${variantName} / ${name}` }
    : { spoken: name, shown: name }
})
</script>

<template>
  <div :data-node-id="binding.nodeId" class="flex items-center gap-1">
    <AppButton
      variant="ghost"
      size="xs"
      :aria-label="names.spoken"
      class="min-w-0 flex-1 justify-start"
      @click="emit('select', binding.nodeId)"
    >
      <component :is="sceneLayerIcon(binding.node)" aria-hidden="true" class="size-3.5 shrink-0" />
      <span class="min-w-0 truncate text-left">{{ names.shown }}</span>
    </AppButton>
    <IconButton
      :disabled="disabled"
      :label="`${panels.detachComponentProperty}: ${names.spoken}`"
      @click="emit('unbind', binding)"
    >
      <icon-hugeicons-unlink-01 class="size-3.5" />
    </IconButton>
  </div>
</template>
