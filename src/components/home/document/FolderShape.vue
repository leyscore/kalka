<script setup lang="ts">
import { computed } from 'vue'

import { folder } from '@/theme/home/folder'

/**
 * The folder a design is drawn as: what is inside shows over the front, which carries the name.
 * Its paper takes `tint`, the chroma and hue of the design's main color; without one it is grey.
 */
const { tint = null, opens = false } = defineProps<{ tint?: string | null; opens?: boolean }>()
defineSlots<{ default: () => unknown; front: () => unknown }>()

const classes = computed(() => folder({ opens }))
</script>

<template>
  <span
    data-slot="folder"
    :class="classes.root()"
    :style="tint ? { '--folder-tint': tint } : undefined"
  >
    <span :class="classes.tab()" />
    <span :class="classes.back()" />
    <span :class="classes.spare()" />
    <span data-slot="preview" :class="classes.sheet()"><slot /></span>
    <span :class="classes.front()"><slot name="front" /></span>
  </span>
</template>
