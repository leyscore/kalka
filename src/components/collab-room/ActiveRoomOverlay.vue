<script setup lang="ts">
import { proxyRefs } from 'vue'

import LeftRoomNotice from './LeftRoomNotice.vue'
import RoomScreen from './RoomScreen.vue'
import { useRoomActions } from './useRoomActions'

/** Over the tab on screen: its room until the document arrives, or a note once it was left. */
const room = proxyRefs(useRoomActions())
</script>

<template>
  <RoomScreen
    v-if="room.pendingStatus"
    :status="room.pendingStatus"
    :name="room.state.localName"
    :sender="room.sender"
    :others-waiting="room.othersWaiting"
    :server-name="room.serverName"
    :desktop-link="room.desktopLink"
    :downloadURL="room.downloadURL"
    :copied="room.copied"
    @copy-link="room.copyLink"
    @rename="room.rename"
    @sign-in="room.signIn"
    @leave="room.leave"
  />
  <LeftRoomNotice v-else-if="room.leftRoom" @dismiss="room.dismissLeftRoomNote" />
</template>
