<script setup lang="ts">
/** Holds the filter that shows the design in the colors someone color-blind sees. */
const { id, matrix } = defineProps<{ id: string; matrix?: string }>()
</script>

<template>
  <svg v-if="matrix" aria-hidden="true" class="absolute size-0">
    <filter :id="id">
      <feColorMatrix :values="matrix" />
    </filter>
  </svg>
</template>
