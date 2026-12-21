<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import type { FollowTarget } from '@/app/presence/types'
import AvatarStack from '@/components/presence/AvatarStack.vue'
import PersonAvatar from '@/components/presence/PersonAvatar.vue'
import type { PresencePersonRow } from '@/components/presence/rows'
import AppButton from '@/components/ui/button/AppButton.vue'
import { slotClasses } from '@/components/ui/styles'
import { peopleControls, peopleStack } from '@/theme/collaboration/people'

import PeerAvatar from './PeerAvatar.vue'
import PeopleMenu from './PeopleMenu.vue'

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

const { common, collaboration: messages } = useI18n()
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
      <PeopleMenu
        v-else
        :people="[person]"
        :following="following"
        data-test-id="collab-self-menu"
        @follow="emit('follow', $event)"
        @rename="rename"
      >
        <template #trigger>
          <button
            type="button"
            data-test-id="collab-local-avatar"
            :aria-label="`${person.name || common.you} (${common.youSuffix})`"
            :class="controls.trigger"
          >
            <PersonAvatar :person="person" :name="person.name || common.you" interactive />
            <span
              v-if="connected"
              role="img"
              :aria-label="messages.connected"
              :class="controls.live"
              data-test-id="collab-live"
            />
          </button>
        </template>
        <AppButton
          v-if="inRoom"
          variant="outline"
          :class="controls.leave"
          data-test-id="collab-leave-room"
          @click="emit('leave')"
        >
          {{ messages.leaveRoom }}
        </AppButton>
      </PeopleMenu>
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
