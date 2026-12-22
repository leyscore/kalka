<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { shallowRef, useId, watch } from 'vue'

import { useCollaborationMessages } from '@kalka/vue'

import { useJoinRoom } from '@/app/collab/join'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import { homeAction } from '@/theme/home/start'

/** "Join room…" on Home: paste a room link or ID to open someone's shared file in a new tab. */
const messages = useCollaborationMessages()
const openRoom = useJoinRoom()
const { content } = usePopoverUI({ content: 'z-50 flex w-80 flex-col gap-2 p-3' })
const problemId = useId()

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
  <PopoverRoot v-model:open="shown">
    <PopoverTrigger data-test-id="home-join-room" :class="homeAction">
      <icon-hugeicons-user-group class="size-4" />{{ messages.joinRoomEllipsis }}
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        data-test-id="home-join-room-popover"
        align="end"
        :side-offset="8"
        :class="content"
      >
        <p class="text-xs text-muted">{{ messages.joinRoomDescription }}</p>
        <div class="flex items-center gap-1.5">
          <AppInput
            v-model="link"
            class="min-w-0 flex-1"
            data-test-id="home-join-room-input"
            autofocus
            :state="refused ? 'invalid' : 'idle'"
            :placeholder="messages.pasteRoomLinkOrId"
            :aria-label="messages.pasteRoomLinkOrId"
            :aria-invalid="refused"
            :aria-describedby="refused ? problemId : undefined"
            @enter="join"
          />
          <AppButton
            data-test-id="home-join-room-submit"
            variant="solid"
            color="primary"
            :disabled="link.trim() === ''"
            @click="join"
          >
            {{ messages.join }}
          </AppButton>
        </div>
        <p v-if="refused" :id="problemId" role="alert" class="text-xs text-error">
          {{ messages.invalidRoomLink }}
        </p>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
