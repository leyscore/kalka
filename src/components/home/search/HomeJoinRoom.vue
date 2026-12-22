<script setup lang="ts">
import { shallowRef, watch } from 'vue'

import { useCollaborationMessages } from '@kalka/vue'

import { useJoinRoom } from '@/app/collab/join'
import SubmitField from '@/components/ui/input/SubmitField.vue'
import AppPopover from '@/components/ui/overlay/AppPopover.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import { homeAction } from '@/theme/home/start'

/** "Join room…" on Home: paste a room link or ID to open someone's shared file in a new tab. */
const messages = useCollaborationMessages()
const openRoom = useJoinRoom()
const { content } = usePopoverUI({ content: 'z-50 flex w-80 flex-col gap-2 p-3' })

const shown = shallowRef(false)
const link = shallowRef('')
/** The link was tried and leads to no room; typing another one takes that back. */
const refused = shallowRef(false)
watch(link, () => {
  refused.value = false
})

function join(): void {
  refused.value = !openRoom(link.value)
  if (refused.value) return
  link.value = ''
  shown.value = false
}
</script>

<template>
  <AppPopover
    v-model:open="shown"
    align="end"
    :surface="content"
    data-test-id="home-join-room-popover"
  >
    <template #trigger>
      <button type="button" data-test-id="home-join-room" :class="homeAction">
        <icon-hugeicons-user-group class="size-4" />{{ messages.joinRoomEllipsis }}
      </button>
    </template>
    <p class="text-xs text-muted">{{ messages.joinRoomDescription }}</p>
    <SubmitField
      v-model="link"
      autofocus
      data-test-id="home-join-room-input"
      :action="messages.join"
      :placeholder="messages.pasteRoomLinkOrId"
      :aria-label="messages.pasteRoomLinkOrId"
      :problem="refused ? messages.invalidRoomLink : undefined"
      @submit="join"
    />
  </AppPopover>
</template>
