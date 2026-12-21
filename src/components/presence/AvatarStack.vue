<script setup lang="ts">
import { computed } from 'vue'

import { useCommonMessages } from '@kalka/vue'

import { useSlotClasses } from '@/components/ui/styles'
import { peopleStack } from '@/theme/collaboration/people'

import PersonAvatar from './PersonAvatar.vue'
import type { PresencePersonRow } from './rows'

/**
 * People overlapping in a row, then "+N" for those who do not fit. Where they are controls, the
 * `person` and `overflow` slots put each in its own; elsewhere the stack is one picture, named by
 * `label`.
 */
const {
  people,
  max = 3,
  size = 'sm',
  label
} = defineProps<{
  people: PresencePersonRow[]
  max?: number
  size?: 'sm' | 'md'
  label?: string
}>()

const common = useCommonMessages()
const classes = useSlotClasses(
  () => peopleStack({ size }),
  () => undefined
)
const hidden = computed(() => Math.max(0, people.length - max))
</script>

<template>
  <div :class="classes.root" :role="label ? 'img' : undefined" :aria-label="label">
    <template v-for="person in people.slice(0, max)" :key="person.clientId ?? 'self'">
      <slot name="person" :person="person">
        <PersonAvatar :person="person" :name="person.name || common.you" :size="size" />
      </slot>
    </template>
    <slot name="overflow" :hidden="hidden">
      <span v-if="hidden > 0" :class="classes.rest">+{{ hidden }}</span>
    </slot>
  </div>
</template>
