<script setup lang="ts">
import { computed, type Component } from 'vue'
import IconBottom from '~icons/hugeicons/arrow-down-to-line'
import IconRight from '~icons/hugeicons/arrow-right-to-line'
import IconCount from '~icons/hugeicons/hash'
import IconSquares from '~icons/hugeicons/layout-grid'
import IconWidth from '~icons/hugeicons/move-horizontal'
import IconHeight from '~icons/hugeicons/move-vertical'
import IconRowGutter from '~icons/hugeicons/separator-horizontal'
import IconColumnGutter from '~icons/hugeicons/separator-vertical'

import { useI18n } from '@kalka/vue'

import type { GuideAlignment, GuideNumber, GuideView } from '@/app/editor/layout/guides'
import NumberField from '@/components/inputs/NumberField.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelGrid from '@/components/ui/panel/PanelGrid.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import { alignmentChoices } from './labels'

/** The size and place of a guide's sections: a grid only has the size of its squares. */
const { guide } = defineProps<{ guide: GuideView }>()
const emit = defineEmits<{
  align: [alignment: GuideAlignment]
  scrub: [field: GuideNumber, value: number]
  scrubEnd: [field: GuideNumber, previous: number]
}>()
const { panels } = useI18n()

/** No number, so the field shows its placeholder, Auto. */
const AUTO = Symbol('auto')

interface NumberRow {
  field: GuideNumber
  label: string
  icon: Component
  value: number | typeof AUTO
  min?: number
  placeholder?: string
  disabled?: boolean
}

const rows = computed<NumberRow[]>(() => {
  const p = panels.value
  if (guide.pattern === 'GRID')
    return [
      { field: 'sectionSize', label: p.gridSize, icon: IconSquares, value: guide.size, min: 1 }
    ]
  const vertical = guide.pattern === 'ROWS'
  // Stretched sections fill the frame, so their size is not theirs to set.
  const stretched = guide.alignment === 'STRETCH'
  return [
    {
      field: 'count',
      label: p.gridCount,
      icon: IconCount,
      value: guide.autoCount ? AUTO : guide.count,
      min: 1,
      placeholder: p.gridAuto
    },
    {
      field: 'sectionSize',
      label: vertical ? p.gridHeight : p.gridWidth,
      icon: vertical ? IconHeight : IconWidth,
      value: stretched ? AUTO : guide.size,
      min: 1,
      placeholder: p.gridAuto,
      disabled: stretched
    },
    {
      field: 'offset',
      label: vertical ? p.gridOffset : p.gridMargin,
      icon: vertical ? IconBottom : IconRight,
      value: guide.offset
    },
    {
      field: 'gutterSize',
      label: p.gridGutter,
      icon: vertical ? IconRowGutter : IconColumnGutter,
      value: guide.gutter,
      min: 0
    }
  ]
})
</script>

<template>
  <PanelGrid :columns="2">
    <template v-for="row in rows" :key="row.field">
      <PanelFieldGroup :label="row.label">
        <NumberField
          :model-value="row.value"
          :placeholder="row.placeholder"
          :disabled="row.disabled"
          :min="row.min"
          :aria-label="row.label"
          @update:model-value="emit('scrub', row.field, $event)"
          @commit="(_value, previous) => emit('scrubEnd', row.field, previous)"
        >
          <template #icon><component :is="row.icon" class="size-3" /></template>
        </NumberField>
      </PanelFieldGroup>
      <PanelFieldGroup v-if="row.field === 'count'" :label="panels.gridType">
        <AppSelect
          :model-value="guide.alignment"
          :options="alignmentChoices(panels, guide.pattern)"
          :label="panels.gridType"
          data-property="layout-guide-type"
          @update:model-value="emit('align', $event)"
        />
      </PanelFieldGroup>
    </template>
  </PanelGrid>
</template>
