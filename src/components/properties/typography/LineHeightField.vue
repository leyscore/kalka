<script setup lang="ts">
import {
  SelectContent,
  SelectItem,
  SelectItemText,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectViewport
} from 'reka-ui'
import { computed } from 'vue'

import type { SceneNode } from '@kalka/scene-graph'
import { useI18n, useRetainedPopup } from '@kalka/vue'

import VariableNumberField from '@/components/properties/VariableNumberField.vue'
import { useSelectUI } from '@/components/ui/select/select'

import {
  parseTypedSpacing,
  typedPixels,
  useShownSpacing,
  useSpacingEdit,
  type ApplySpacing
} from './spacing'

/** The height of a text's lines: automatic, in pixels or as a share of the font size. */
const { apply, node } = defineProps<{
  node: SceneNode
  /** Writes a unit or mode change, one undo step; the layer itself by default. */
  apply?: ApplySpacing
}>()
/** Both in pixels: `update` while a drag goes on, `commit` when it ends. */
const emit = defineEmits<{ update: [value: number]; commit: [value: number, previous: number] }>()

const { panels } = useI18n()
const { editor, write } = useSpacingEdit(
  () => node,
  () => apply
)
const { open, portalActive } = useRetainedPopup()
const classes = useSelectUI()

const mode = computed(() => {
  if (node.lineHeight === null && !node.boundVariables.lineHeight) return 'AUTO'
  return node.lineHeightUnit
})
const modes = computed(() => [
  { value: 'AUTO', label: panels.value.auto },
  { value: 'PIXELS', label: panels.value.lineHeightPixels },
  { value: 'PERCENT', label: panels.value.lineHeightPercent }
])
/** An automatic height shows about what it comes to, so a drag starts from there. */
const pixels = computed(() => node.lineHeight ?? Math.round((node.fontSize || 14) * 1.2))
const { shown, suffix, toPixels } = useShownSpacing({
  node: () => node,
  percent: () => mode.value === 'PERCENT',
  pixels: () => pixels.value
})

function setAutomatic() {
  const label = 'Use automatic line height'
  const reset = () => write({ lineHeight: null, lineHeightUnit: 'PIXELS' }, label)
  if (apply) return reset()
  editor.undo.runBatch(label, () => {
    if (node.boundVariables.lineHeight) editor.unbindVariable(node.id, 'lineHeight')
    reset()
  })
}

const setHeight = (lineHeight: number, lineHeightUnit: SceneNode['lineHeightUnit']) =>
  write({ lineHeight, lineHeightUnit }, 'Set line height')

function setMode(next: string) {
  if (next === 'AUTO') setAutomatic()
  else if ((next === 'PIXELS' || next === 'PERCENT') && next !== mode.value)
    setHeight(pixels.value, next)
}

/** Figma's field also takes `Auto`, `150%` and `24px`, which a number field does not read. */
function readTyped(expression: string) {
  const typed = parseTypedSpacing(expression)
  if (typed?.auto) setAutomatic()
  else if (typed) setHeight(typedPixels(typed, node), typed.unit)
}
</script>

<template>
  <VariableNumberField
    binding-path="lineHeight"
    data-property="line-height"
    :node-id="node.id"
    :aria-label="panels.lineHeight"
    :model-value="shown"
    :suffix="suffix"
    :min="0"
    @update:model-value="emit('update', toPixels($event))"
    @commit="(value, before) => emit('commit', toPixels(value), toPixels(before))"
    @invalid="readTyped"
  >
    <template #icon><icon-hugeicons-baseline class="size-3" /></template>
    <template v-if="mode === 'AUTO'" #display>
      <span class="min-w-0 flex-1 truncate text-surface">{{ panels.auto }}</span>
    </template>
    <template #after-variable>
      <SelectRoot v-model:open="open" :model-value="mode" @update:model-value="setMode">
        <!-- Pressing the button must not start dragging the field's number. -->
        <SelectTrigger
          class="flex shrink-0 items-center self-stretch px-1 text-muted"
          :aria-label="panels.lineHeightMode"
          @pointerdown.stop
        >
          <icon-hugeicons-chevron-down class="size-3" />
        </SelectTrigger>
        <SelectPortal v-if="portalActive">
          <SelectContent position="popper" :side-offset="4" :class="classes.content">
            <SelectViewport>
              <SelectItem
                v-for="{ label, value } in modes"
                :key="value"
                :value="value"
                :class="classes.item"
              >
                <SelectItemText>{{ label }}</SelectItemText>
              </SelectItem>
            </SelectViewport>
          </SelectContent>
        </SelectPortal>
      </SelectRoot>
    </template>
  </VariableNumberField>
</template>
