<script setup lang="ts">
import { omit } from 'es-toolkit/object'
import { computed } from 'vue'

import { variableUnit } from '@kalka/dom-css/export'
import type {
  Color,
  TokenExpression,
  VariableCollectionMode,
  VariableValue
} from '@kalka/scene-graph'
import { randomHex } from '@kalka/scene-graph/random'
import { normalizeDecimalComma, useI18n } from '@kalka/vue'

import type { AliasCandidate } from '@/app/editor/tokens/aliases'
import type { TokenRow } from '@/app/editor/tokens/list'
import {
  aliasTarget,
  colorValue,
  parseTokenValueText,
  solidFill,
  tokenValueText
} from '@/app/editor/tokens/values'
import ColorInput from '@/components/ColorPicker/ColorInput.vue'
import { BindingPill, VariablePicker } from '@/components/ui/binding'
import FillSwatch from '@/components/ui/paint/FillSwatch.vue'
import AppCheckbox from '@/components/ui/toggle/AppCheckbox.vue'
import DraftInput from '@/components/variables/inspector/DraftInput.vue'
import { useFieldClasses } from '@/components/variables/inspector/useFieldClasses'
import { useTokensPanel } from '@/components/variables/useTokensPanel'

/** What a token is worth in one mode: a value of its type, or another variable of that type. */
const { row, mode, alone, candidates, code } = defineProps<{
  row: TokenRow
  mode: VariableCollectionMode
  /** The collection's only mode, which then needs no name. */
  alone: boolean
  candidates: AliasCandidate[]
  /** Whether CSS can be written in place of a number; what is written always shows. */
  code: boolean
}>()

const { variables: messages } = useI18n()
const { editor, detach } = useTokensPanel()
const classes = useFieldClasses()

const token = computed(() => row.variable)
const stored = computed(() => token.value.valuesByMode[mode.modeId])
const drawn = computed(() => row.values.find(({ modeId }) => modeId === mode.modeId))
const target = computed(() => aliasTarget(stored.value))
const color = computed(() => colorValue(stored.value))
const isNumber = computed(() => token.value.type === 'FLOAT')
const unit = computed(() => {
  const written = isNumber.value ? variableUnit(token.value) : 'none'
  return written === 'none' ? undefined : written
})
const pickerLabel = computed(() =>
  alone ? messages.value.useVariable : `${mode.name}: ${messages.value.useVariable}`
)

function write(value: VariableValue, gesture?: string) {
  editor.updateVariableValue(token.value.id, mode.modeId, value, gesture)
}

function writeTyped(text: string) {
  const value = parseTokenValueText(
    token.value,
    isNumber.value ? normalizeDecimalComma(text) : text
  )
  if (value === undefined) return false
  write(value)
}

/** Everything done in the color picker between opening and closing it is one undo step. */
let gesture: string | undefined
function pickerToggled(open: boolean) {
  gesture = open ? `variable-color:${token.value.id}:${randomHex(8)}` : undefined
}
const writeColor = (picked: Color) => write(picked, gesture)

/** CSS to write in place of the number, which stays what the canvas draws. */
function writeExpression(text: string) {
  const css = text.trim()
  const resolved = stored.value
  const expressions: Record<string, TokenExpression> = omit(token.value.expressions ?? {}, [
    mode.modeId
  ])
  if (css && typeof resolved === 'number') expressions[mode.modeId] = { css, resolved }
  editor.updateVariableToken(token.value.id, {
    expressions: Object.keys(expressions).length > 0 ? expressions : undefined
  })
}
</script>

<template>
  <div :class="classes.field">
    <span v-if="!alone" :class="classes.label">{{ mode.name }}</span>
    <div :class="classes.valueRow">
      <div v-if="drawn?.alias" :class="classes.alias">
        <FillSwatch v-if="drawn.color" :fill="solidFill(drawn.color)" class="size-5 shrink-0" />
        <BindingPill class="min-w-0 flex-1" :label="drawn.alias" />
      </div>
      <ColorInput
        v-else-if="color"
        editable
        :color="color"
        @update="writeColor"
        @open-change="pickerToggled"
      />
      <AppCheckbox
        v-else-if="token.type === 'BOOLEAN'"
        :model-value="stored === true"
        :ariaLabel="mode.name"
        @update:model-value="write"
      />
      <DraftInput
        v-else
        :key="token.id"
        :type="isNumber ? 'number' : 'text'"
        :stored="tokenValueText(token, stored)"
        :unit="unit"
        :apply="writeTyped"
      />
      <VariablePicker
        side="left"
        :items="candidates"
        :selected="target"
        :state="target ? 'bound' : 'unbound'"
        :trigger-label="pickerLabel"
        :search-placeholder="messages.searchVariables"
        :empty-label="messages.noMatchingVariables"
        :detach-label="messages.detachVariable"
        data-test-id="variables-use-variable"
        @select="write({ aliasId: $event })"
        @detach="detach(token.id, mode.modeId)"
      />
    </div>
    <DraftInput
      v-if="isNumber && !drawn?.alias && (code || drawn?.expression)"
      :key="token.id"
      code
      :stored="token.expressions?.[mode.modeId]?.css ?? ''"
      :placeholder="messages.expression"
      :apply="writeExpression"
    />
  </div>
</template>
