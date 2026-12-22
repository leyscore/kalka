<script setup lang="ts">
import { computed } from 'vue'

import {
  useComponentProperties,
  useExposedInstances,
  usePanelMessages,
  useSlotProperties
} from '@kalka/vue'

import AssetThumbnail from '@/components/assets-panel/AssetThumbnail.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

import ExposedInstanceGroup from './ExposedInstanceGroup.vue'
import InstancePropertyList from './InstancePropertyList.vue'
import SlotPropertyRow from './slot/SlotPropertyRow.vue'

/** What the selected instances can change of their component. */
const own = useComponentProperties()
const nested = useExposedInstances()
const { add, clear, options, reset, selectLayers, slots } = useSlotProperties()
const panels = usePanelMessages()

/** Whether there is anything besides the instance's own properties. */
const hasParts = computed(() => nested.value.length + slots.value.length > 0)
/** A component set's instance usually only chooses variants, and the section says so. */
const label = computed(() => {
  const others = hasParts.value || own.controls.value.some(({ type }) => type !== 'VARIANT')
  return others ? panels.value.componentProperties : panels.value.variants
})
</script>

<template>
  <PanelSection
    v-if="own.active.value || hasParts"
    :label="label"
    :ui="{ title: 'text-component' }"
  >
    <div class="flex flex-col gap-1">
      <InstancePropertyList :edits="own" />
      <ExposedInstanceGroup
        v-for="{ id, name } in nested"
        :key="id"
        :name="name"
        :instance-id="id"
      />
      <SlotPropertyRow
        v-for="slot in slots"
        :key="slot.id"
        :slot="slot"
        :options="options(slot.id)"
        @add="(componentId) => add(slot.frameId, componentId)"
        @clear="clear(slot.frameId)"
        @reset="reset(slot.frameId)"
        @select-layers="selectLayers(slot.offendingIds)"
      >
        <!-- As large as the tile the list of components draws around it. -->
        <template #thumbnail="{ id }"><AssetThumbnail alt="" :node-id="id" :size="32" /></template>
      </SlotPropertyRow>
    </div>
  </PanelSection>
</template>
