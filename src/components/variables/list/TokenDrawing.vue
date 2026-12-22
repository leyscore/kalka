<script setup lang="ts">
import { tv } from 'tailwind-variants'

import type { TokenDrawing } from '@/app/editor/tokens/drawing'
import { tokenDrawing } from '@/theme/tokens/list'

/** A value as it looks: a gap as a bar, a radius as a corner, a font as its letters. */
const { drawing } = defineProps<{ drawing: TokenDrawing }>()
const look = tv(tokenDrawing)
</script>

<template>
  <span
    aria-hidden="true"
    :class="look({ kind: drawing.kind })"
    :style="{ '--drawn': drawing.css }"
    :data-drawing="drawing.kind"
    ><template v-if="drawing.kind === 'size' || drawing.kind === 'family'">Aa</template></span
  >
</template>
