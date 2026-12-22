<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { computed, ref } from 'vue'

import { showsRoomDocument } from '@/app/collab/room/status'
import HandoffDialog from '@/components/handoff/HandoffDialog.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import { shareButton } from '@/theme/collaboration/share'

import ClientLinkSection from './ClientLinkSection.vue'
import ConnectedRoom from './ConnectedRoom.vue'
import { useCollabPanelContext } from './context'
import HandoffEntry from './HandoffEntry.vue'
import ShareOrJoinRoom from './ShareOrJoinRoom.vue'

/** Share, and the panel of every way to: a room, a client's link, a handoff to developers. */
const panel = useCollabPanelContext()
const popover = usePopoverUI({ content: 'z-50 w-[340px] p-3.5' })

const connection = computed(() => {
  const { status } = panel.state
  if (status === null) return 'idle'
  return showsRoomDocument(status) ? 'connected' : 'joining'
})

const handoffOpen = ref(false)

/** The dialog covers the editor, so the panel makes way for it. */
function openHandoff(): void {
  panel.popoverOpen = false
  handoffOpen.value = true
}
</script>

<template>
  <PopoverRoot v-model:open="panel.popoverOpen">
    <PopoverTrigger
      data-test-id="collab-share-button"
      :data-connection="connection"
      :class="shareButton({ connection })"
    >
      {{ panel.messages.share }}
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        align="end"
        side="bottom"
        :side-offset="8"
        :class="popover.content"
        data-test-id="collab-popover"
        @open-auto-focus.prevent
      >
        <ConnectedRoom v-if="panel.state.inRoom" />
        <ShareOrJoinRoom v-else />
        <ClientLinkSection />
        <HandoffEntry @open="openHandoff" />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
  <HandoffDialog v-model:open="handoffOpen" />
</template>
