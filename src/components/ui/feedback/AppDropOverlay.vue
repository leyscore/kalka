<script setup lang="ts">
import { tv } from 'tailwind-variants'

import { useSlotClasses, type ThemeUI } from '@/components/ui/styles'
import theme from '@/theme/feedback/drop-overlay'
import { veilTransition } from '@/theme/motion/styles'

/** The outline and message over a surface while files are dragged across it. */
const {
  accepts = true,
  shape = 'surface',
  label,
  ui,
  visible
} = defineProps<{
  visible: boolean
  /** What a drop will do, or why it will not; only the outline shows without it. */
  label?: string
  shape?: keyof (typeof theme)['variants']['shape']
  /** A surface that refuses the drop is drawn muted. */
  accepts?: boolean
  ui?: ThemeUI<typeof theme>
}>()
const overlay = tv(theme)
const classes = useSlotClasses(
  () => overlay({ shape: shape, accepts: accepts }),
  () => ui
)
</script>

<template>
  <Transition v-bind="veilTransition">
    <div v-if="visible" data-slot="drop-overlay" :class="classes.root">
      <span v-if="label" role="status" :class="classes.label">
        <icon-hugeicons-image-plus v-if="accepts" class="size-3.5" />
        {{ label }}
      </span>
    </div>
  </Transition>
</template>
