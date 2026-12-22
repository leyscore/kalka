<script setup lang="ts">
/** Lays demos of the side panel out at its real width, beside what they last reported. */
const { entries } = defineProps<{ entries: string[] }>()
defineSlots<{ default(): unknown }>()
</script>

<template>
  <div
    class="flex items-start gap-6 [&>section]:w-[240px] [&>section]:overflow-hidden [&>section]:rounded-lg [&>section]:border [&>section]:border-border [&>section]:bg-panel"
  >
    <slot />
    <ol aria-label="Events" class="w-48 text-xs text-muted">
      <li v-for="(entry, place) in entries" :key="place">{{ entry }}</li>
    </ol>
  </div>
</template>
