<script setup lang="ts">
import { tv } from 'tailwind-variants'

import { useSlotClasses, type ThemeUI } from '@/components/ui/styles'
import theme from '@/theme/feedback/drop-overlay'

/** The outline and message over a surface while files are dragged across it. */
const props = withDefaults(
  defineProps<{
    visible: boolean
    /** What a drop will do, or why it will not; only the outline shows without it. */
    label?: string
    shape?: keyof (typeof theme)['variants']['shape']
    /** A surface that refuses the drop is drawn muted. */
    accepts?: boolean
    ui?: ThemeUI<typeof theme>
  }>(),
  { shape: 'surface', accepts: true }
)
const overlay = tv(theme)
const classes = useSlotClasses(
  () => overlay({ shape: props.shape, accepts: props.accepts }),
  () => props.ui
)
</script>

<template>
  <Transition
    enter-active-class="transition-opacity duration-150"
    enter-from-class="opacity-0"
    leave-active-class="transition-opacity duration-150"
    leave-to-class="opacity-0"
  >
    <div v-if="props.visible" data-slot="drop-overlay" :class="classes.root">
      <span v-if="props.label" role="status" :class="classes.label">
        <icon-hugeicons-image-plus v-if="props.accepts" class="size-3.5" />
        {{ props.label }}
      </span>
    </div>
  </Transition>
</template>
