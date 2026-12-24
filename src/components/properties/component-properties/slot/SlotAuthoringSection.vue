<script setup lang="ts">
import { usePanelMessages, useSlotAuthoring } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

import SlotDefinitionRow from './SlotDefinitionRow.vue'

/** The slots a main component offers its instances; a plain frame inside it can become one. */
const authoring = useSlotAuthoring()
const { active, canCreate, slots } = authoring
const panels = usePanelMessages()
</script>

<template>
  <PanelSection v-if="active" :label="panels.slots">
    <div class="flex flex-col gap-1.5">
      <AppButton
        v-if="canCreate"
        variant="soft"
        class="self-start"
        data-property="create-slot"
        @click="authoring.create()"
      >
        <icon-hugeicons-square-dashed class="size-3.5 text-slot" />{{ panels.createSlot }}
      </AppButton>
      <SlotDefinitionRow v-for="slot in slots" :key="slot.id" v-bind="{ slot, authoring }" />
    </div>
  </PanelSection>
</template>
