<script setup lang="ts">
import { usePanelMessages } from '@kalka/vue'

import ComponentCreateMenu from '@/components/properties/component-properties/create/ComponentCreateMenu.vue'
import SelectionActionsControl from '@/components/properties/SelectionActionsControl.vue'
import PanelHeader from '@/components/ui/panel/PanelHeader.vue'
import { designPanel } from '@/theme/panel/design'

import SelectionSections from './SelectionSections.vue'

/** Several selected layers: how many, and what can be set on all of them at once. */
const { count } = defineProps<{ count: number }>()

const panels = usePanelMessages()
const classes = designPanel()
</script>

<template>
  <div data-test-id="design-panel-multi" :class="classes.column()">
    <PanelHeader>
      <template #icon>
        <icon-hugeicons-layers-01 :class="classes.glyph()" aria-hidden="true" />
      </template>
      <span role="heading" aria-level="2">{{ panels.layersCount({ count: String(count) }) }}</span>
      <template #actions>
        <SelectionActionsControl show-boolean-operations />
        <ComponentCreateMenu />
      </template>
    </PanelHeader>
    <SelectionSections />
  </div>
</template>
