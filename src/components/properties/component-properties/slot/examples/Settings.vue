<script setup lang="ts">
import { computed, ref } from 'vue'

import type { SlotDefinitionControl } from '@kalka/vue'

import DemoPanels from '@/components/properties/component-properties/examples/DemoPanels.vue'
import { useEventLog } from '@/components/properties/component-properties/examples/log'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

import SlotSettingsPopover from '../SlotSettingsPopover.vue'
import { slotComponents } from './components'

const { entries, record } = useEventLog()

const preferred = ref(['item'])
const options = computed(() =>
  slotComponents('item', 'divider', 'button').map((option) => ({
    ...option,
    preferred: preferred.value.includes(option.id)
  }))
)
const slot = computed((): SlotDefinitionControl => ({
  id: 'items',
  name: 'Items',
  description: 'Put list items here',
  maxChildren: 3,
  minChildren: 1,
  preferred: options.value.filter((option) => option.preferred),
  preferredOnly: true
}))

function prefer(id: string, on: boolean) {
  preferred.value = [...preferred.value.filter((other) => other !== id), ...(on ? [id] : [])]
  record(`${on ? 'prefer' : 'unprefer'} ${id}`)
}
</script>

<template>
  <DemoPanels :entries="entries">
    <PanelSection label="Slots">
      <div class="flex items-center gap-1">
        <span class="flex-1 truncate text-xs text-surface">{{ slot.name }}</span>
        <SlotSettingsPopover
          :options="options"
          :slot="slot"
          @describe="(text) => record(`describe: ${text}`)"
          @limit="
            ({ maxChildren, minChildren }) =>
              record(`limits: ${minChildren ?? '-'}..${maxChildren ?? '-'}`)
          "
          @prefer="prefer"
          @restrict="(only) => record(`preferred only: ${only}`)"
        />
      </div>
    </PanelSection>
  </DemoPanels>
</template>
