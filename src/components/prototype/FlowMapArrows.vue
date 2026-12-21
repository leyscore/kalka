<script lang="ts">
/** An arrow of the flow map: a path in the map's own pixels, dashed when it opens an overlay. */
export interface FlowMapArrow {
  key: string
  d: string
  overlay: boolean
}
</script>

<script setup lang="ts">
/** The flow map's arrows, drawn over its cards; they take no pointer events. */
const { arrows, width, height } = defineProps<{
  arrows: readonly FlowMapArrow[]
  width: number
  height: number
}>()
</script>

<template>
  <svg
    class="pointer-events-none absolute top-0 left-0 text-accent"
    :width="width"
    :height="height"
    aria-hidden="true"
  >
    <defs>
      <marker
        id="flow-map-arrow"
        viewBox="0 0 8 8"
        refX="2"
        refY="4"
        markerWidth="7"
        markerHeight="7"
        orient="auto"
      >
        <path d="M0,0 L8,4 L0,8 z" fill="currentColor" />
      </marker>
    </defs>
    <path
      v-for="arrow in arrows"
      :key="arrow.key"
      :d="arrow.d"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      :stroke-dasharray="arrow.overlay ? '4 3' : undefined"
      marker-end="url(#flow-map-arrow)"
    />
  </svg>
</template>
