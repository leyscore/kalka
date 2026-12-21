<script setup lang="ts">
import { useId } from 'vue'

import type { FlowMapArrow } from '@/app/prototype/flow-map'
import { flowMap } from '@/theme/prototype/flow-map'

/** The flow map's arrows, drawn over its cards; they take no pointer events. */
const { arrows, width, height } = defineProps<{
  arrows: readonly FlowMapArrow[]
  width: number
  height: number
}>()
const headId = useId()
const theme = flowMap()
</script>

<template>
  <svg aria-hidden="true" :class="theme.arrows()" :width="width" :height="height">
    <defs>
      <marker
        :id="headId"
        orient="auto"
        viewBox="0 0 8 8"
        refX="2"
        refY="4"
        markerWidth="7"
        markerHeight="7"
      >
        <path fill="currentColor" d="M0,0 L8,4 L0,8 z" />
      </marker>
    </defs>
    <path
      v-for="{ key, d, overlay } in arrows"
      :key="key"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      :d="d"
      :stroke-dasharray="overlay ? '4 3' : undefined"
      :marker-end="`url(#${headId})`"
    />
  </svg>
</template>
