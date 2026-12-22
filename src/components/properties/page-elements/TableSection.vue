<script setup lang="ts">
import { computed, type Component } from 'vue'
import IconAlignLeft from '~icons/hugeicons/align-left'
import IconDown from '~icons/hugeicons/arrow-down-02'
import IconLeft from '~icons/hugeicons/arrow-left-02'
import IconRight from '~icons/hugeicons/arrow-right-02'
import IconUp from '~icons/hugeicons/arrow-up-02'
import IconColumnDelete from '~icons/hugeicons/delete-column'
import IconRowDelete from '~icons/hugeicons/delete-row'
import IconColumnLeft from '~icons/hugeicons/insert-column-left'
import IconColumnRight from '~icons/hugeicons/insert-column-right'
import IconRowDown from '~icons/hugeicons/insert-row-down'
import IconRowUp from '~icons/hugeicons/insert-row-up'
import IconAlignCenter from '~icons/hugeicons/text-align-center'
import IconAlignRight from '~icons/hugeicons/text-align-right'

import { useI18n, usePageTable, type PageTableAction } from '@kalka/vue'

import NumberField from '@/components/inputs/NumberField.vue'
import IconSegments from '@/components/properties/fields/IconSegments.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

/** The rows and columns of a table of a page kept as it was written. */
const table = usePageTable()
const { panels } = useI18n()

type Icons = Record<PageTableAction['kind'], Component>
const ROW_ICONS: Icons = {
  before: IconRowUp,
  after: IconRowDown,
  back: IconUp,
  forth: IconDown,
  delete: IconRowDelete
}
const COLUMN_ICONS: Icons = {
  before: IconColumnLeft,
  after: IconColumnRight,
  back: IconLeft,
  forth: IconRight,
  delete: IconColumnDelete
}

const lines = computed(() => [
  { label: panels.value.tableRow, actions: table.value?.rows ?? [], icons: ROW_ICONS },
  { label: panels.value.tableColumn, actions: table.value?.columns ?? [], icons: COLUMN_ICONS }
])
const alignments = computed(() => [
  { value: 'left' as const, label: panels.value.alignLeft, icon: IconAlignLeft },
  { value: 'center' as const, label: panels.value.alignCenterHorizontally, icon: IconAlignCenter },
  { value: 'right' as const, label: panels.value.alignRight, icon: IconAlignRight }
])

function setWidth(width: number) {
  const { column, edit } = table.value ?? {}
  if (column) edit?.({ kind: 'columnWidth', at: column.at, width: Math.round(width) })
}

function align(value: 'left' | 'center' | 'right') {
  const { column, edit } = table.value ?? {}
  if (column) edit?.({ kind: 'alignColumn', at: column.at, align: value })
}
</script>

<template>
  <PanelSection v-if="table" :label="panels.table" data-test-id="table-section">
    <div class="flex flex-col gap-2">
      <div
        v-for="{ actions, icons, label } in lines"
        :key="label"
        class="flex items-center justify-between text-xs text-muted"
      >
        <span>{{ label }}</span>
        <div class="flex gap-0.5">
          <IconButton
            v-for="{ disabled, id, kind, label: name, run } in actions"
            :key="id"
            :data-table-action="id"
            :disabled="disabled"
            :label="name"
            @click="run"
          >
            <component :is="icons[kind]" class="size-3.5" />
          </IconButton>
        </div>
      </div>
      <div v-if="table.column" class="grid grid-cols-2 gap-2">
        <PanelFieldGroup :label="panels.tableColumnWidth">
          <NumberField
            data-property="column-width"
            icon="W"
            :aria-label="panels.tableColumnWidth"
            :min="1"
            :model-value="table.column.width"
            @commit="setWidth"
          />
        </PanelFieldGroup>
        <PanelFieldGroup :label="panels.tableColumnAlignment">
          <IconSegments
            data-property="column-alignment"
            :label="panels.tableColumnAlignment"
            :segments="alignments"
            :value="table.column.align"
            @choose="align"
          />
        </PanelFieldGroup>
      </div>
    </div>
  </PanelSection>
</template>
