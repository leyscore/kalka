<script lang="ts">
import type { ThemeUI } from '@/components/ui/styles'
import type { SwitchTheme } from '@/theme/toggle/switch'

export type AppSwitchUI = ThemeUI<SwitchTheme>

export interface AppSwitchProps {
  label: string
  size?: keyof SwitchTheme['variants']['size']
  /** `mixed` when the selection holds both on and off: the thumb waits in the middle. */
  state?: keyof SwitchTheme['variants']['state']
  ui?: AppSwitchUI
}
</script>

<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from 'reka-ui'
import { tv } from 'tailwind-variants'

import { useSlotClasses } from '@/components/ui/styles'
import theme from '@/theme/toggle/switch'

const props = withDefaults(defineProps<AppSwitchProps>(), { size: 'sm', state: 'idle' })
const on = defineModel<boolean>({ required: true })

const switchStyles = tv(theme)
const classes = useSlotClasses(
  () => switchStyles({ size: props.size, state: props.state }),
  () => props.ui
)
</script>

<template>
  <SwitchRoot
    v-model="on"
    :aria-label="props.label"
    :data-mixed="props.state === 'mixed' || undefined"
    :class="classes.root"
  >
    <SwitchThumb :class="classes.thumb" />
  </SwitchRoot>
</template>
