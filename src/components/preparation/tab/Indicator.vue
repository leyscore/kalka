<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import type { EditorPreparationProgress } from '@/app/editor/preparation/types'
import { preparationPercent } from '@/components/preparation/presentation'
import { motionStyles } from '@/theme/motion/styles'

/** The turning ring on the tab of a document that is still opening, with how far it has come. */
const { progress } = defineProps<{ progress: EditorPreparationProgress | null }>()

const { diagnostics } = useI18n()
/** The range is given only once the total is known; until then the ring just says it is busy. */
const range = computed(() => {
  const now = preparationPercent(progress)
  return now === null ? {} : { 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': now }
})
</script>

<template>
  <span
    v-bind="range"
    role="progressbar"
    class="relative flex size-3 shrink-0 items-center justify-center text-primary"
    :aria-label="diagnostics.preparingDocument"
  >
    <icon-hugeicons-loader-circle :class="['size-3', motionStyles.spinner]" />
  </span>
</template>
