<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import type { FollowTarget } from '@/app/presence/types'
import PersonAvatar from '@/components/presence/PersonAvatar.vue'
import type { PresencePersonRow } from '@/components/presence/rows'
import AppButton from '@/components/ui/button/AppButton.vue'
import { slotClasses } from '@/components/ui/styles'
import { peopleControls } from '@/theme/collaboration/people'

import PeopleMenu from './PeopleMenu.vue'

/** Your own avatar, which opens your row, to change your name, and the way out of the room. */
const { you, live, inRoom } = defineProps<{
  you: PresencePersonRow
  following: FollowTarget | null
  /** Marks you as live: someone else is in the room. */
  live: boolean
  inRoom: boolean
}>()
const emit = defineEmits<{ leave: [] }>()

const { common, collaboration: messages } = useI18n()
const classes = slotClasses(peopleControls())
</script>

<template>
  <PeopleMenu :people="[you]" :following="following" data-test-id="collab-self-menu">
    <template #trigger>
      <button
        type="button"
        data-test-id="collab-local-avatar"
        :aria-label="`${you.name || common.you} (${common.youSuffix})`"
        :class="classes.trigger"
      >
        <PersonAvatar :person="you" :name="you.name || common.you" interactive />
        <span
          v-if="live"
          role="img"
          :aria-label="messages.connected"
          :class="classes.live"
          data-test-id="collab-live"
        />
      </button>
    </template>
    <AppButton
      v-if="inRoom"
      variant="outline"
      :class="classes.leave"
      data-test-id="collab-leave-room"
      @click="emit('leave')"
    >
      {{ messages.leaveRoom }}
    </AppButton>
  </PeopleMenu>
</template>
