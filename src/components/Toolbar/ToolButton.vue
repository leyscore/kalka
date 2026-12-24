<script setup lang="ts">
import { ToolbarButton } from 'reka-ui'
import { tv } from 'tailwind-variants'
import type { Component } from 'vue'

import type { ToolbarUI } from '@/components/Toolbar/types'
import { useSlotClasses } from '@/components/ui/styles'
import theme from '@/theme/toolbar'

/** One icon button of the toolbar; its slot holds a badge over the icon, such as unread comments. */
const {
  active = false,
  mobile = false,
  ui
} = defineProps<{
  icon: Component
  label: string
  /** The tool or mode is on: announced as pressed and drawn highlighted. */
  active?: boolean
  mobile?: boolean
  ui?: ToolbarUI
}>()
const emit = defineEmits<{ click: [event: MouseEvent] }>()

const toolbar = tv(theme)
const classes = useSlotClasses(
  () => toolbar({ active, mobile }),
  () => ui
)
</script>

<template>
  <ToolbarButton
    :aria-label="label"
    :aria-pressed="active"
    :data-active="active || undefined"
    :data-mobile="mobile || undefined"
    :class="classes.button"
    @click="emit('click', $event)"
  >
    <component :is="icon" :class="classes.icon" />
    <slot />
  </ToolbarButton>
</template>
