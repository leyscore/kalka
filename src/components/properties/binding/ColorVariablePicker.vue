<script setup lang="ts">
import { colorToHexRaw } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'

import { useVariablePickerTexts } from './picker-texts'
import VariableBindingPicker from './VariableBindingPicker.vue'

/** Picks, creates or detaches the variable of the color field around it. */
const { color } = defineProps<{
  /** The value a new variable starts with. */
  color: Color
}>()
const texts = useVariablePickerTexts((panels) =>
  panels.createColorVariable({ value: `#${colorToHexRaw(color)}` })
)
</script>

<template>
  <VariableBindingPicker v-bind="texts" />
</template>
