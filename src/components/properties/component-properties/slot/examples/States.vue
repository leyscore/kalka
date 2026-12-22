<script setup lang="ts">
import { ref } from 'vue'

import type { SlotLimit } from '@kalka/vue'

import ComponentPropertyTextField from '@/components/properties/component-properties/ComponentPropertyTextField.vue'
import DemoPanels from '@/components/properties/component-properties/examples/DemoPanels.vue'
import { useEventLog } from '@/components/properties/component-properties/examples/log'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

import SlotPropertyRow from '../SlotPropertyRow.vue'
import { slotComponents } from './components'

const { entries, record } = useEventLog()
const title = ref('Settings')
const options = slotComponents('item', 'item-icon', 'divider', 'button', 'avatar')

function slot(name: string, itemCount: number, ...limits: SlotLimit[]) {
  const preferredOnly = limits.some((limit) => limit.kind === 'preferred')
  return { name, itemCount, limits, modified: name !== 'Header', preferredOnly }
}
/** From untouched content to every limit broken. */
const slots = [
  slot('Header', 2),
  slot('Body', 3),
  slot(
    'Items',
    5,
    { kind: 'minimum', count: 1, met: true },
    { kind: 'maximum', count: 3, met: false },
    { kind: 'preferred', offending: 1, met: false }
  ),
  slot('Actions', 1, { kind: 'maximum', count: 2, met: true }),
  slot('Footer', 0, { kind: 'minimum', count: 1, met: false })
]
</script>

<template>
  <DemoPanels :entries="entries">
    <PanelSection label="Component properties" :ui="{ title: 'text-component' }">
      <div class="flex flex-col gap-1.5">
        <PanelFieldGroup label="Title">
          <ComponentPropertyTextField
            label="Title"
            :value="title"
            @update="(text) => (title = text)"
          />
        </PanelFieldGroup>
        <SlotPropertyRow
          v-for="item in slots"
          :key="item.name"
          :options="options"
          :slot="item"
          @add="(id) => record(`${item.name}: add ${id}`)"
          @clear="record(`${item.name}: delete contents`)"
          @reset="record(`${item.name}: reset`)"
          @select-layers="record(`${item.name}: select layers`)"
        />
      </div>
    </PanelSection>
  </DemoPanels>
</template>
