<script setup lang="ts">
import type { Color } from '@kalka/scene-graph/primitives'

import type { OkHCLControls } from '#vue/controls/color-model/types'
import { useColorModel } from '#vue/controls/color-model/use'

const {
  color,
  editable = false,
  okhcl = null
} = defineProps<{ color: Color; editable?: boolean; okhcl?: OkHCLControls | null }>()
const emit = defineEmits<{ update: [color: Color] }>()

const { hex, updateHex, updateColor } = useColorModel({
  color: () => color,
  onUpdate: (next) => emit('update', next)
})
const actions = { updateFromHex: updateHex, updateColor }
</script>

<template>
  <slot v-bind="{ color, editable, hex, okhcl, actions }" />
</template>
