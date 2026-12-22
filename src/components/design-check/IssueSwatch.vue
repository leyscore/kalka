<script setup lang="ts">
import type { IssueSwatch } from '@/app/editor/design-check/format'
import { designCheck } from '@/theme/design-check'

/** The color an issue is about, or a sample of text in the two colors that lack contrast. */
const { swatch } = defineProps<{ swatch: IssueSwatch }>()
const styles = designCheck()
</script>

<template>
  <span
    v-if="swatch.kind === 'contrast'"
    data-contrast-sample
    aria-hidden="true"
    :style="{ color: swatch.foreground, backgroundColor: swatch.background }"
    :class="styles.contrastSwatch()"
  >
    Aa
  </span>
  <span
    v-else
    aria-hidden="true"
    :style="{ backgroundColor: swatch.color }"
    :class="styles.swatch()"
  />
</template>
