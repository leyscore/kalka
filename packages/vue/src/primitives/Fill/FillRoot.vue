<script setup lang="ts">
import { toRef } from 'vue'

import type { Fill } from '@kalka/scene-graph'

import type { FillRootSlots } from './types'
import { useFill } from './useFill'

const { fill } = defineProps<{ fill: Fill }>()
const emit = defineEmits<{ update: [fill: Fill] }>()
defineSlots<FillRootSlots>()

const { category, swatchBackground, transparent, actions } = useFill(
  toRef(() => fill),
  (next) => emit('update', next)
)
</script>

<template>
  <slot v-bind="{ fill, category, swatchBackground, transparent, actions }" />
</template>
