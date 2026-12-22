<script setup lang="ts">
import { motion } from 'motion-v'
import { tv } from 'tailwind-variants'

import { useMotionTransitions } from '@/app/shell/motion/transitions'
import theme from '@/theme/toolbar'

/** The arrow to the toolbar's next or previous page, gone when there is none that way. */
const { available } = defineProps<{ available: boolean }>()
const emit = defineEmits<{ click: [] }>()

const { quick } = useMotionTransitions()
const navigationAction = tv(theme)().navigationAction()
</script>

<template>
  <motion.button
    :disabled="!available"
    :data-disabled="!available || undefined"
    :class="navigationAction"
    :animate="{ opacity: available ? 1 : 0 }"
    :transition="quick"
    @click="emit('click')"
  >
    <slot />
  </motion.button>
</template>
