<script setup lang="ts">
import { layerRow } from '@/theme/layers/tree'

/** Opens and closes the layers inside a layer. One without any leaves the room of the arrow. */
const { name, foldable, expanded } = defineProps<{
  name: string
  foldable: boolean
  expanded: boolean
}>()
const emit = defineEmits<{ toggle: [] }>()

const { fold, foldIcon, leaf } = layerRow()
</script>

<template>
  <button
    v-if="foldable"
    type="button"
    tabindex="-1"
    data-slot="disclosure"
    :aria-label="name"
    :aria-expanded="expanded"
    :data-expanded="expanded || undefined"
    :class="fold()"
    @click.stop="emit('toggle')"
  >
    <icon-hugeicons-chevron-right :class="foldIcon()" />
  </button>
  <span v-else data-slot="disclosure-placeholder" :class="leaf()" />
</template>
