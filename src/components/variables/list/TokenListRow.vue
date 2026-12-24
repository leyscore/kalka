<script setup lang="ts">
import { ListboxItem } from 'reka-ui'
import { computed } from 'vue'

import type { VariableCollectionMode, VariableValue } from '@kalka/scene-graph'

import { tokenDrawing } from '@/app/editor/tokens/drawing'
import type { TokenModeValue, TokenRow } from '@/app/editor/tokens/list'
import { parseTokenValueText, solidFill, tokenValueText } from '@/app/editor/tokens/values'
import BindingPill from '@/components/ui/binding/BindingPill.vue'
import FillSwatch from '@/components/ui/paint/FillSwatch.vue'
import { rowClasses } from '@/components/variables/list/row-classes'
import TokenCellInput from '@/components/variables/list/TokenCellInput.vue'
import TokenDrawing from '@/components/variables/list/TokenDrawing.vue'
import { NAME_CELL } from '@/components/variables/list/useCellEditing'

/** One token: its name, what it is for, and its value in each mode on screen. */
const {
  row,
  modes,
  editing,
  nameLabel,
  code = false
} = defineProps<{
  row: TokenRow
  modes: readonly VariableCollectionMode[]
  /** The cell being typed in: `NAME_CELL`, or the mode of a value. */
  editing?: string
  /** What the column of names is called. */
  nameLabel: string
  /** Shows the custom property's name too. */
  code?: boolean
}>()
const emit = defineEmits<{
  select: [event: CustomEvent<{ originalEvent: Event }>]
  /** A cell to type in, or none once typing is over. */
  edit: [cell?: string]
  rename: [name: string]
  setValue: [modeId: string, value: VariableValue]
}>()

const classes = computed(() => (code ? rowClasses.code : rowClasses.plain))
const cells = computed(() => {
  const byMode = new Map(row.values.map((value) => [value.modeId, value]))
  return modes.flatMap(({ modeId, name }) => {
    const value = byMode.get(modeId)
    return value ? [{ name, value, drawing: tokenDrawing(row.variable, modeId) }] : []
  })
})

/** Only the last part of the name is typed here; the group in front of it stays. */
function nameTyped(text = '') {
  emit('edit')
  const label = text.trim()
  if (label && label !== row.label)
    emit(
      'rename',
      row.variable.name.replace(/[^/]*$/, () => label)
    )
}

/** Numbers and texts are typed in the list. What needs a control of its own is left to the inspector. */
function editValue({ modeId }: TokenModeValue) {
  const { type, valuesByMode } = row.variable
  const typed = type === 'FLOAT' || type === 'STRING'
  if (typed && typeof valuesByMode[modeId] !== 'object') emit('edit', modeId)
}

function valueTyped(modeId: string, text?: string) {
  emit('edit')
  const value = text === undefined ? undefined : parseTokenValueText(row.variable, text)
  if (value !== undefined && value !== row.variable.valuesByMode[modeId])
    emit('setValue', modeId, value)
}
</script>

<template>
  <ListboxItem
    :value="row.variable.id"
    :class="classes.root"
    :data-variable-id="row.variable.id"
    data-test-id="variable-row"
    @select="emit('select', $event)"
  >
    <span :class="classes.name" @dblclick.stop="emit('edit', NAME_CELL)">
      <TokenCellInput
        v-if="editing === NAME_CELL"
        :value="row.label"
        :label="nameLabel"
        @done="nameTyped"
      />
      <span v-else :class="classes.label">{{ row.label }}</span>
      <span v-if="row.variable.description" :class="classes.description">
        {{ row.variable.description }}
      </span>
    </span>
    <span v-if="code" :class="classes.cssName">--{{ row.cssName }}</span>
    <span
      v-for="{ name, value, drawing } in cells"
      :key="value.modeId"
      :class="classes.value"
      @dblclick.stop="editValue(value)"
    >
      <TokenCellInput
        v-if="editing === value.modeId"
        :value="tokenValueText(row.variable, row.variable.valuesByMode[value.modeId])"
        :label="name"
        @done="valueTyped(value.modeId, $event)"
      />
      <template v-else>
        <FillSwatch v-if="value.color" :fill="solidFill(value.color)" :class="classes.swatch" />
        <TokenDrawing v-else-if="drawing" :drawing="drawing" />
        <span v-if="value.expression" :class="classes.expression">{{ value.expression }}</span>
        <BindingPill v-else-if="value.alias" :label="value.alias" />
        <span v-else class="truncate">{{ value.css }}</span>
      </template>
    </span>
  </ListboxItem>
</template>
