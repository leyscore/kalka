<script setup lang="ts">
/** The line a property follows over time, across its whole lane. */
const { path, length } = defineProps<{
  path: string
  /** The milliseconds the lane shows. */
  length: number
}>()
</script>

<template>
  <svg :viewBox="`0 0 ${length} 100`" preserveAspectRatio="none" aria-hidden="true">
    <path :d="path" vector-effect="non-scaling-stroke" />
  </svg>
</template>
