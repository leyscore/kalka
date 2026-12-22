<script setup lang="ts">
import { usePanelMessages, useSlotAuthoring } from '@kalka/vue'

import AssetThumbnail from '@/components/assets-panel/AssetThumbnail.vue'
import DraftField from '@/components/properties/fields/DraftField.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

import SlotSettingsPopover from './SlotSettingsPopover.vue'

/** The slots a main component offers its instances; a plain frame inside it can become one. */
const authoring = useSlotAuthoring()
const { active, canCreate, slots } = authoring
const panels = usePanelMessages()

function rename(slot: { id: string; name: string }, entry: string) {
  const name = entry.trim()
  if (!name || name === slot.name) return false
  authoring.rename(slot.id, name)
  return true
}
</script>

<template>
  <PanelSection v-if="active" :label="panels.slots">
    <div class="flex flex-col gap-1.5">
      <AppButton
        v-if="canCreate"
        class="self-start"
        data-property="create-slot"
        variant="soft"
        @click="authoring.create()"
      >
        <icon-hugeicons-square-dashed class="size-3.5 text-slot" />
        {{ panels.createSlot }}
      </AppButton>
      <div
        v-for="slot in slots"
        :key="slot.id"
        :data-property="`slot-definition-${slot.name}`"
        class="flex items-center gap-1"
      >
        <DraftField
          leave-on-enter
          class="flex-1"
          :accept="(entry) => rename(slot, entry)"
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
    </div>
  </PanelSection>
</template>
