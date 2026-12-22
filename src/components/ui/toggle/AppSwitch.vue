<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from 'reka-ui'
import { tv } from 'tailwind-variants'

import { useSlotClasses, type ThemeUI } from '@/components/ui/styles'
import theme, { type SwitchTheme } from '@/theme/toggle/switch'

const {
  size = 'sm',
  state = 'idle',
  label,
  ui
} = defineProps<{
  label: string
  size?: keyof SwitchTheme['variants']['size']
  /** `mixed` when the selection holds both on and off: the thumb waits in the middle. */
  state?: keyof SwitchTheme['variants']['state']
  ui?: ThemeUI<SwitchTheme>
}>()
const on = defineModel<boolean>({ required: true })

const switchStyles = tv(theme)
const classes = useSlotClasses(
  () => switchStyles({ size: size, state: state }),
  () => ui
)
</script>

<template>
  <SwitchRoot
    v-model="on"
    :aria-label="label"
    :data-mixed="state === 'mixed' || undefined"
    :class="classes.root"
  >
    <SwitchThumb :class="classes.thumb" />
  </SwitchRoot>
</template>
