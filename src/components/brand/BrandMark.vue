<script setup lang="ts">
import { brandMark } from '@/theme/brand'

import { brandArtworkURL, type BrandArtwork, type BrandGround } from './artwork'

/** Kalka's logo. Beside the name it is `decorative`, so the name is not read twice. */
const {
  variant = 'micro',
  appearance = 'light',
  decorative,
  class: own
} = defineProps<{
  variant?: BrandArtwork
  /** The ground it stands on. */
  appearance?: BrandGround
  decorative?: boolean
  class?: string
}>()
</script>

<template>
  <!-- The size in the markup holds the logo's place until the stylesheet and the drawing load. -->
  <img
    width="16"
    height="16"
    :alt="decorative ? '' : 'Kalka'"
    :src="brandArtworkURL(variant, appearance)"
    :class="brandMark({ class: own })"
  />
</template>
