<script setup lang="ts">
import { colorToCSS } from '@kalka/scene-graph/color'

import { slotClasses } from '@/components/ui/styles'
import { peopleStack, personPicture } from '@/theme/collaboration/people'

import type { PresencePersonRow } from './rows'

/** One person of a stack: their picture, and how many agents they run in their color. */
const {
  person,
  name,
  size = 'sm',
  interactive = false,
  followed = false
} = defineProps<{
  person: PresencePersonRow
  /** What the picture is called, which for you may be a word rather than a name. */
  name: string
  size?: 'sm' | 'md'
  /** It sits in a control. */
  interactive?: boolean
  followed?: boolean
}>()

const classes = slotClasses(peopleStack())
</script>

<template>
  <span :class="classes.person">
    <img
      :class="personPicture({ size, interactive, followed, stacked: true })"
      :src="person.picture"
      :alt="name"
      draggable="false"
    />
    <span
      v-if="person.agents.length > 0"
      :class="classes.agents"
      :style="{ color: colorToCSS(person.color) }"
    >
      <icon-hugeicons-sparkle :class="classes.agentsIcon" />{{ person.agents.length }}
    </span>
  </span>
</template>
