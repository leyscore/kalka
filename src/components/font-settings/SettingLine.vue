<script setup lang="ts">
const { label, description } = defineProps<{ label: string; description: string }>()
defineSlots<{ default(): unknown }>()
</script>

<template>
  <div class="grid grid-cols-[1fr_auto] gap-2">
    <div>
      <p class="text-3xs font-medium text-surface">{{ label }}</p>
      <p class="mt-0.5 text-3xs leading-relaxed text-muted">{{ description }}</p>
    </div>
    <slot />
  </div>
</template>
