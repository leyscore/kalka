<script setup lang="ts">
import { usePanelMessages, type SlotDefinitionControl, type useSlotAuthoring } from '@kalka/vue'

import AssetThumbnail from '@/components/assets-panel/AssetThumbnail.vue'
import DraftField from '@/components/properties/fields/DraftField.vue'
import IconButton from '@/components/ui/button/IconButton.vue'

import SlotSettingsPopover from './SlotSettingsPopover.vue'

/** One slot of a main component: its name to edit, its settings and a way to remove it. */
const { authoring, slot } = defineProps<{
  slot: SlotDefinitionControl
  authoring: ReturnType<typeof useSlotAuthoring>
}>()
const panels = usePanelMessages()

function rename(entry: string) {
  const name = entry.trim()
  const renamed = name !== '' && name !== slot.name
  if (renamed) authoring.rename(slot.id, name)
  return renamed
}
</script>

<template>
  <div :data-property="`slot-definition-${slot.name}`" class="flex items-center gap-1">
    <DraftField
      leave-on-enter
      class="flex-1"
      :accept="rename"
      :label="panels.slotName"
      :value="slot.name"
    />
    <SlotSettingsPopover
      :slot="slot"
      :options="authoring.options(slot.id)"
      @describe="(text) => authoring.describe(slot.id, text)"
      @limit="(limits) => authoring.setLimits(slot.id, limits)"
      @prefer="(id, preferred) => authoring.setPreferred(slot.id, id, preferred)"
      @restrict="(only) => authoring.setPreferredOnly(slot.id, only)"
    >
      <!-- As large as the tile the list of components draws around it. -->
      <template #thumbnail="{ id }">
        <AssetThumbnail alt="" :node-id="id" :size="32" />
      </template>
    </SlotSettingsPopover>
    <IconButton :label="panels.removeSlot" @click="authoring.remove(slot.id)">
      <icon-hugeicons-minus class="size-3.5" />
    </IconButton>
  </div>
</template>
