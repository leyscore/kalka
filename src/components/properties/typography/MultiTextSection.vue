<script setup lang="ts">
import { computed } from 'vue'

import { useI18n, useNodeProps, useSharedStyleBinding } from '@kalka/vue'

import NumberField from '@/components/inputs/NumberField.vue'
import AppliedStyle from '@/components/properties/styles/AppliedStyle.vue'
import StylePicker from '@/components/properties/styles/StylePicker.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelGrid from '@/components/ui/panel/PanelGrid.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

/**
 * Typography for several text layers at once, as Figma keeps its Text section for a selection of
 * texts: a text style applies to all of them, and their size changes together, shown mixed when
 * they differ.
 */
const { panels } = useI18n()
const { commitProp, merged, updateProp } = useNodeProps()
const style = useSharedStyleBinding('text')
const { active, styleId } = style
const appliedId = computed(() => (typeof styleId.value === 'string' ? styleId.value : null))
const size = computed(() => merged('fontSize'))
</script>

<template>
  <PanelSection v-if="active" :label="panels.typography">
    <template #actions>
      <StylePicker
        kind="text"
        :current-style-id="appliedId"
        @apply="style.bind"
        @create="style.createStyle"
      />
    </template>
    <AppliedStyle :binding="style" />
    <PanelGrid v-if="styleId === null" :columns="2">
      <PanelFieldGroup :label="panels.fontSize">
        <NumberField
          data-property="fontSize"
          :aria-label="panels.fontSize"
          :model-value="size"
          :min="1"
          @update:model-value="updateProp('fontSize', $event)"
          @commit="(value, before) => commitProp('fontSize', value, before)"
        />
      </PanelFieldGroup>
    </PanelGrid>
  </PanelSection>
</template>
