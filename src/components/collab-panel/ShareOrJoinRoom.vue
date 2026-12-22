<script setup lang="ts">
import AppButton from '@/components/ui/button/AppButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import SubmitField from '@/components/ui/input/SubmitField.vue'
import { slotClasses } from '@/components/ui/styles'
import { sharePanel } from '@/theme/collaboration/share'

import { useCollabPanelContext } from './context'
import RoomName from './RoomName.vue'
import SharePermission from './SharePermission.vue'

/**
 * The Share panel outside a room: put the file on your server or in a live room, or join someone
 * else's. The first of these on offer is the main action.
 */
const panel = useCollabPanelContext()
const classes = slotClasses(sharePanel())
</script>

<template>
  <h2 :class="classes.title">{{ panel.messages.shareThisFile }}</h2>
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
    <p :class="classes.note" class="mt-1.5">{{ panel.messages.serverShareOnDescription }}</p>
    <SharePermission
      v-model:link-role="panel.linkRoleDraft"
      class="mt-1 mb-3"
      :server="panel.serverName"
      editable
    />
  </template>

  <div :class="classes.field">
    <AppInput
      class="min-w-0 flex-1"
      readonly
      model-value=""
      :placeholder="panel.messages.roomLink"
      :aria-label="panel.messages.roomLink"
    />
    <AppButton
      :variant="panel.serverName ? 'soft' : 'solid'"
      :color="panel.serverName ? 'neutral' : 'primary'"
      data-test-id="collab-share-file"
      @click="panel.share"
    >
      {{ panel.messages.copyLink }}
    </AppButton>
  </div>
  <p :class="classes.note" class="mt-1.5">{{ panel.messages.shareThisFileDescription }}</p>
  <SharePermission class="mt-1" />
  <RoomName input-id="collab-name-input" />

  <section :class="classes.section">
    <p :class="classes.lead">{{ panel.messages.orJoinRoom }}</p>
    <SubmitField
      v-model="panel.joinInput"
      look="soft"
      data-test-id="collab-join-input"
      :action="panel.messages.join"
      :placeholder="panel.messages.pasteRoomLinkOrId"
      :aria-label="panel.messages.pasteRoomLinkOrId"
      :problem="panel.joinError ? panel.messages.invalidRoomLink : undefined"
      :problem-class="classes.problem"
      @submit="panel.join"
    />
  </section>
</template>
