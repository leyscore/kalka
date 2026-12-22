<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed, type Component } from 'vue'

import { slotClasses } from '@/components/ui/styles'
import { tokensSidebar } from '@/theme/tokens/panel'

/** A row of the sidebar: a collection, a group with how many tokens it holds, or an action. */
const { active = false, depth } = defineProps<{
  label: string
  icon?: Component
  count?: number
  active?: boolean
  /** Set for a group: how many groups it is inside of. */
  depth?: number
}>()

const sidebar = tv(tokensSidebar)
const classes = computed(() => slotClasses(sidebar({ nested: depth !== undefined })))
</script>

<template>
  <button
    type="button"
    :class="classes.item"
    :style="depth === undefined ? undefined : { '--depth': depth }"
    :data-active="active || undefined"
    :aria-current="active ? 'true' : undefined"
  >
    <component :is="icon" v-if="icon" :class="classes.icon" aria-hidden="true" />
    <span :class="classes.label">{{ label }}</span>
    <span v-if="count !== undefined" :class="classes.count">{{ count }}</span>
  </button>
</template>
