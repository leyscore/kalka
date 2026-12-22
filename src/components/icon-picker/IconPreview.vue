<script setup lang="ts">
import { computed } from 'vue'

/**
 * An icon in the text color. Its markup only cuts the shape out of a filled box, so nothing in it
 * runs in the page, and the box stays empty until there is a shape.
 */
const { svg } = defineProps<{ svg?: string | null }>()

const shape = computed(() =>
  svg ? `url("data:image/svg+xml,${encodeURIComponent(svg)}")` : undefined
)
</script>

<template>
  <span
    class="inline-block size-4 shrink-0 mask-(--icon-preview) mask-contain mask-center mask-no-repeat data-[drawn]:bg-current"
    :style="{ '--icon-preview': shape }"
    :data-drawn="shape && ''"
    aria-hidden="true"
  />
</template>
