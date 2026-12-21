<script setup lang="ts">
import { computed, proxyRefs } from 'vue'

import { selectTarget } from '@kalka/vue'

import CopyLinkButton from '@/components/collab-room/CopyLinkButton.vue'
import DesktopLinks from '@/components/collab-room/DesktopLinks.vue'
import { roomStatusText } from '@/components/collab-room/statusText'
import { useRoomActions } from '@/components/collab-room/useRoomActions'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import { slotClasses } from '@/components/ui/styles'
import { roomStatusLine } from '@/theme/collaboration/room'

import { useCollabPanelContext } from './context'
import RoomName from './RoomName.vue'
import SharePermission from './SharePermission.vue'

/**
 * The Share panel in a room. A live room has a link, a name for you, and a way out. A server
 * keeps its files in a room for good and names people by their account, so it only has a link.
 */
const panel = useCollabPanelContext()
const room = proxyRefs(useRoomActions())
const status = slotClasses(roomStatusLine())

const summary = computed(() =>
  roomStatusText(
    panel.messages,
    panel.state.status ?? 'connecting',
    panel.state.peers.length,
    panel.inServerRoom ? panel.serverName : null
  )
)
</script>

<template>
  <p data-test-id="collab-room-status" :data-status="panel.state.status" :class="status.root">
    <span aria-hidden="true" :class="status.dot" />
    {{ summary }}
  </p>

  <template v-if="panel.inServerRoom">
    <AppAlert
      v-if="panel.viewOnly"
      class="mb-3"
      tone="warning"
      :heading="panel.messages.serverViewOnlyBadge"
      :description="panel.messages.serverViewOnly"
    />
    <CopyLinkButton
      v-if="panel.serverLink"
      class="mb-3 w-full"
      variant="outline"
      color="neutral"
      :copied="panel.copied"
      :label="panel.messages.serverCopyFileLink"
      data-test-id="collab-copy-server-link"
      @click="panel.copyLink(panel.serverLink)"
    />
    <SharePermission
      v-if="panel.serverName"
      class="mb-1.5"
      :server="panel.serverName"
      :link-role="panel.linkRole"
      :editable="panel.canChangeLinkRole"
      @update:link-role="panel.setLinkRole"
    />
  </template>

  <template v-else>
    <div class="mb-1.5 text-xs font-medium text-surface">{{ panel.messages.roomLink }}</div>
    <SharePermission class="mb-1.5" />
    <div class="mb-3 flex items-center gap-1.5">
      <AppInput
        class="min-w-0 flex-1"
        readonly
        :model-value="panel.shareURL"
        :aria-label="panel.messages.roomLink"
        data-test-id="collab-room-link"
        @focus="selectTarget($event)"
      />
      <CopyLinkButton
        variant="solid"
        color="primary"
        :copied="panel.copied"
        :label="panel.messages.copyLink"
        data-test-id="collab-copy-link"
        @click="panel.copyLink(panel.shareURL)"
      />
    </div>
    <RoomName input-id="collab-room-name-input" @enter="panel.saveName" @change="panel.saveName" />
  </template>

  <div
    class="mt-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-border pt-3"
  >
    <DesktopLinks
      v-if="room.desktopLink"
      place="panel"
      :openURL="room.desktopLink"
      :downloadURL="room.downloadURL"
    />
    <AppButton
      v-if="!panel.inServerRoom"
      class="ml-auto shrink-0"
      color="neutral"
      data-test-id="collab-leave"
      @click="panel.leave"
    >
      {{ panel.messages.leaveRoom }}
    </AppButton>
  </div>
</template>
