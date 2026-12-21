<script setup lang="ts">
import { tv } from 'tailwind-variants'

import { slotClasses } from '@/components/ui/styles'
import { tokensSidebar } from '@/theme/tokens/panel'

/** A row of the sidebar: a collection or a group, with how many tokens it holds. */
const { active, depth } = defineProps<{
  label: string
  count: number
  active: boolean
  /** How many groups it is inside of. */
  depth?: number
}>()

const classes = slotClasses(tv(tokensSidebar)())
</script>

<template>
  <button
    type="button"
    :class="classes.item"
    :style="depth === undefined ? undefined : { '--depth': depth }"
    :data-active="active || undefined"
    :aria-current="active ? 'true' : undefined"
  >
    <span class="truncate">{{ label }}</span>
    <span :class="classes.count">{{ count }}</span>
  </button>
</template>
