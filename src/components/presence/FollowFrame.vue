<script setup lang="ts">
import { useEventListener } from '@vueuse/core'
import { computed } from 'vue'

import { colorToCSS, readableForeground } from '@kalka/scene-graph/color'
import { useCollaborationMessages } from '@kalka/vue'

import type { FollowedLabel } from '@/app/presence/following'
import { isEditing } from '@/app/shell/keyboard/focus'
import { slotClasses } from '@/components/ui/styles'
import { followFrame } from '@/theme/collaboration/presence'

/** Says whose view this canvas follows, in their color, until you stop. */
const { followed } = defineProps<{ followed: FollowedLabel }>()
const emit = defineEmits<{ stop: [] }>()

const messages = useCollaborationMessages()
const classes = slotClasses(followFrame())

const who = computed(() => {
  const { name, owner } = followed
  return owner
    ? messages.value.followingAgent({ agent: name, owner })
    : messages.value.followingPerson({ name })
})
const colors = computed(() => {
  const theirs = colorToCSS(followed.color)
  return {
    frame: { borderColor: theirs },
    // Their color can be pale or deep, so the words take whichever reads on it.
    bar: { background: theirs, color: colorToCSS(readableForeground(followed.color)) }
  }
})

// Escape first belongs to whatever handled it, and to the field being typed in.
useEventListener(window, 'keydown', (event: KeyboardEvent) => {
  if (event.key !== 'Escape' || event.defaultPrevented || isEditing(event)) return
  emit('stop')
})
</script>

<template>
  <div data-test-id="follow-frame" :class="classes.root" :style="colors.frame">
    <div role="status" :class="classes.bar" :style="colors.bar">
      <icon-hugeicons-sparkle v-if="followed.kind === 'agent'" :class="classes.icon" />
      <span :class="classes.who">{{ who }}</span>
      <button type="button" data-test-id="follow-stop" :class="classes.stop" @click="emit('stop')">
        {{ messages.stopFollowingShort }}
      </button>
    </div>
  </div>
</template>
