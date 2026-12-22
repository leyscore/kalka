<script setup lang="ts">
import { computed } from 'vue'

import { colorToHexRaw } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'
import { useI18n } from '@kalka/vue'

import VariableBindingPicker from './VariableBindingPicker.vue'

/** Picks, creates or detaches the variable of the color field around it. */
const { color } = defineProps<{
  /** The value a new variable starts with. */
  color: Color
}>()
const { common, panels } = useI18n()
const value = computed(() => `#${colorToHexRaw(color)}`)
</script>

<template>
  <VariableBindingPicker
    :trigger-label="panels.applyVariable"
    :search-placeholder="common.search"
    :empty-label="panels.noVariablesFound"
    :detach-label="panels.detachVariable"
    :create-label="panels.createColorVariable({ value })"
    :create-name-placeholder="panels.variableName"
    :create-submit-label="panels.create"
  />
</template>
