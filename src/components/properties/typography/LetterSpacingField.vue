<script setup lang="ts">
import type { SceneNode } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import VariableNumberField from '@/components/properties/VariableNumberField.vue'

import {
  parseTypedSpacing,
  typedPixels,
  useShownSpacing,
  useSpacingEdit,
  type ApplySpacing
} from './spacing'

/** The space between a text's letters, in pixels or as a share of the font size, as in Figma. */
const { apply, node } = defineProps<{
  node: SceneNode
  /** Writes a unit change, one undo step; the layer itself by default. */
  apply?: ApplySpacing
}>()
/** Both in pixels: `update` while a drag goes on, `commit` when it ends. */
const emit = defineEmits<{ update: [value: number]; commit: [value: number, previous: number] }>()

const { panels } = useI18n()
const { write } = useSpacingEdit(
  () => node,
  () => apply
)
const { shown, suffix, toPixels } = useShownSpacing({
  node: () => node,
  percent: () => node.letterSpacingUnit === 'PERCENT',
  pixels: () => node.letterSpacing
})

/** Figma's field also takes `2%` and `1px`, switching the unit it shows. */
function readTyped(expression: string) {
  const typed = parseTypedSpacing(expression)
  if (!typed || typed.auto) return
  const letterSpacing = typedPixels(typed, node)
  write({ letterSpacing, letterSpacingUnit: typed.unit }, 'Set letter spacing')
}
</script>

<template>
  <VariableNumberField
    binding-path="letterSpacing"
    data-property="letter-spacing"
    :node-id="node.id"
    :aria-label="panels.letterSpacing"
    :model-value="shown"
    :suffix="suffix"
    @update:model-value="emit('update', toPixels($event))"
    @commit="(value, before) => emit('commit', toPixels(value), toPixels(before))"
    @invalid="readTyped"
  >
    <template #icon><icon-hugeicons-a-large-small class="size-3" /></template>
  </VariableNumberField>
</template>
