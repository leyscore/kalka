<script setup lang="ts">
import PresenceList from '@/components/presence/PresenceList.vue'
import type { PresencePersonRow } from '@/components/presence/rows'
import AppPopover from '@/components/ui/overlay/AppPopover.vue'
import { slotClasses } from '@/components/ui/styles'
import { presenceCard } from '@/theme/collaboration/presence'

/** A control of the avatar stack that opens a list of people, with room for more under it. */
defineOptions({ inheritAttrs: false })

const { people } = defineProps<{ people: PresencePersonRow[] }>()

const classes = slotClasses(presenceCard())
</script>

<template>
  <AppPopover v-bind="$attrs" align="end" :surface="classes.root">
    <template #trigger><slot name="trigger" /></template>
    <PresenceList :rows="people" />
    <slot />
  </AppPopover>
</template>
