<script setup lang="ts">
import { computed } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'

import { useCollabPanelContext } from './context'
import RoomName from './RoomName.vue'
import SharePermission from './SharePermission.vue'

/**
 * The Share panel outside a room: put the file on your server or in a live room, or join someone
 * else's. The first of these on offer is the main action.
 */
const panel = useCollabPanelContext()
const PROBLEM_ID = 'collab-join-error'

const joinField = computed(() => {
  const invite = panel.messages.pasteRoomLinkOrId
  return {
    placeholder: invite,
    'aria-label': invite,
    'aria-invalid': panel.joinError,
    'aria-describedby': panel.joinError ? PROBLEM_ID : undefined
  }
})
</script>

<template>
  <div class="mb-3">
    <RoomName input-id="collab-name-input" @enter="panel.share" />
  </div>

  <template v-if="panel.serverName">
    <AppButton
      class="w-full"
      variant="solid"
      color="primary"
      size="md"
      data-test-id="collab-share-server"
      @click="panel.shareOnServer"
    >
      <template #leading><icon-hugeicons-server-stack-01 class="size-3.5" /></template>
      {{ panel.messages.serverShareOn({ server: panel.serverName }) }}
    </AppButton>
    <p class="mt-1 text-[11px] text-muted">{{ panel.messages.serverShareOnDescription }}</p>
    <SharePermission
      v-model:link-role="panel.linkRoleDraft"
      class="mt-1 mb-3"
      :server="panel.serverName"
      editable
    />
  </template>

  <AppButton
    class="w-full"
    :variant="panel.serverName ? 'outline' : 'solid'"
    :color="panel.serverName ? 'neutral' : 'primary'"
    size="md"
    data-test-id="collab-share-file"
    @click="panel.share"
  >
    <template #leading><icon-hugeicons-share-01 class="size-3.5" /></template>
    {{ panel.messages.shareThisFile }}
  </AppButton>
  <p class="mt-1 text-[11px] text-muted">{{ panel.messages.shareThisFileDescription }}</p>
  <SharePermission class="mt-1 mb-3" />

  <p
    class="mb-2 flex items-center gap-2 text-[11px] text-muted before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border"
  >
    {{ panel.messages.orJoinRoom }}
  </p>

  <div class="flex items-center gap-1.5">
    <AppInput
      v-model="panel.joinInput"
      v-bind="joinField"
      class="min-w-0 flex-1"
      :state="panel.joinError ? 'invalid' : 'idle'"
      data-test-id="collab-join-input"
      @enter="panel.join"
    />
    <AppButton
      variant="solid"
      color="primary"
      :disabled="panel.joinInput.trim() === ''"
      data-test-id="collab-join-room-button"
      @click="panel.join"
    >
      {{ panel.messages.join }}
    </AppButton>
  </div>
  <p
    v-if="panel.joinError"
    :id="PROBLEM_ID"
    role="alert"
    class="mt-1.5 text-xs text-error"
    data-test-id="collab-join-error"
  >
    {{ panel.messages.invalidRoomLink }}
  </p>
</template>
