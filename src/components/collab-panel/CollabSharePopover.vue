<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { computed, ref } from 'vue'

import { showsRoomDocument } from '@/app/collab/room/status'
import ClientLinkSection from '@/components/collab-panel/ClientLinkSection.vue'
import ConnectedRoom from '@/components/collab-panel/ConnectedRoom.vue'
import { useCollabPanelContext } from '@/components/collab-panel/context'
import ShareOrJoinRoom from '@/components/collab-panel/ShareOrJoinRoom.vue'
import HandoffDialog from '@/components/handoff/HandoffDialog.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import { shareButton } from '@/theme/collaboration/share-button'

const collab = useCollabPanelContext()
const cls = usePopoverUI({ content: 'z-50 w-72 p-3' })
const connection = computed(() => {
  const status = collab.state.status
  if (!status) return 'idle'
  return showsRoomDocument(status) ? 'connected' : 'joining'
})
/** Prepare for developers opens over the editor, once the Share panel has closed. */
const handoffOpen = ref(false)

function openHandoff(): void {
  collab.popoverOpen = false
  handoffOpen.value = true
}
</script>

<template>
  <PopoverRoot v-model:open="collab.popoverOpen">
    <PopoverTrigger as-child>
      <button
        data-test-id="collab-share-button"
        :data-connection="connection"
        :class="shareButton({ connection })"
      >
        {{ collab.messages.share }}
      </button>
    </PopoverTrigger>

    <PopoverPortal>
      <PopoverContent
        data-test-id="collab-popover"
        :class="cls.content"
        :side-offset="8"
        side="bottom"
        align="end"
        @open-auto-focus.prevent
      >
        <ConnectedRoom v-if="collab.state.inRoom" />
        <ShareOrJoinRoom v-else />
        <ClientLinkSection />
        <button
          type="button"
          class="mt-2 flex w-full items-center gap-2.5 rounded-xl bg-panel-field p-2.5 text-left outline-none hover:bg-panel-field-hover focus-visible:ring-1 focus-visible:ring-panel-focus"
          data-slot="handoff-entry"
          @click="openHandoff"
        >
          <icon-hugeicons-source-code class="size-3.5 shrink-0 text-muted" />
          <span class="min-w-0 flex-1">
            <span class="block text-xs font-medium text-surface">
              {{ collab.messages.handoffEntry }}
            </span>
            <span class="block text-[11px] text-muted">
              {{ collab.messages.handoffEntryDescription }}
            </span>
          </span>
          <icon-hugeicons-arrow-right-01 class="size-3.5 shrink-0 text-muted" />
        </button>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
  <HandoffDialog v-model:open="handoffOpen" />
</template>
