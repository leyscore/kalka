<script setup lang="ts">
import { canvasNotice } from '@/theme/notice-bar'

import ColorVisionNotice from './ColorVisionNotice.vue'
import PickLayerNotice from './PickLayerNotice.vue'

/** What the canvas has to say at its top: that its colors are changed, or that a pick is awaited. */
const ui = canvasNotice()
</script>

<template>
  <div :class="ui.layer()">
    <PickLayerNotice />
    <ColorVisionNotice />
  </div>
</template>
