<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import type { FollowTarget } from '@/app/presence/types'
import AvatarStack from '@/components/presence/AvatarStack.vue'
import type { PresencePersonRow } from '@/components/presence/rows'
import { slotClasses } from '@/components/ui/styles'
import { peopleControls, peopleStack } from '@/theme/collaboration/people'

import PeerAvatar from './PeerAvatar.vue'
import PeopleMenu from './PeopleMenu.vue'
import SelfMenu from './SelfMenu.vue'

/** You, up to three collaborators, and a menu of everyone, as the controls of the top bar. */
const {
  rows,
  following,
  connected = false,
  inRoom = false
} = defineProps<{
  /** You first, then everyone else in the room. */
  rows: PresencePersonRow[]
  following: FollowTarget | null
  /** Someone else is in the room, which marks you as live. */
  connected?: boolean
  /** There is a room to leave. */
  inRoom?: boolean
}>()
const emit = defineEmits<{
  follow: [target: FollowTarget | null]
  rename: [agentId: string, name: string]
  leave: []
}>()

/** You and three others. */
const SHOWN = 4

const { collaboration: messages } = useI18n()
const controls = slotClasses(peopleControls())
const stack = slotClasses(peopleStack({ interactive: true }))

function rename(agentId: string, name: string): void {
  emit('rename', agentId, name)
}
</script>

<template>
  <AvatarStack :people="rows" :max="SHOWN" data-test-id="collab-avatars">
    <template #person="{ person }">
      <PeerAvatar
        v-if="person.clientId !== undefined"
        :person="person"
        :client-id="person.clientId"
        :following="following"
        @follow="emit('follow', $event)"
      />
      <SelfMenu
        v-else
        :you="person"
        :following="following"
        :live="connected"
        :in-room="inRoom"
        @follow="emit('follow', $event)"
        @rename="rename"
        @leave="emit('leave')"
      />
    </template>

    <!-- Cards that open by pointing leave out the keyboard and touch; this menu does not. -->
    <template #overflow="{ hidden }">
      <PeopleMenu
        v-if="rows.length > 1"
        :people="rows"
        :following="following"
        @follow="emit('follow', $event)"
        @rename="rename"
      >
        <template #trigger>
          <button
            type="button"
            data-test-id="collab-everyone"
            :aria-label="
              hidden > 0 ? messages.morePeople({ count: String(hidden) }) : messages.inThisRoom
            "
            :class="stack.rest"
          >
            <template v-if="hidden > 0">+{{ hidden }}</template>
            <icon-hugeicons-chevron-down v-else :class="controls.chevron" />
          </button>
        </template>
      </PeopleMenu>
    </template>
  </AvatarStack>
</template>
