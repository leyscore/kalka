<script setup lang="ts">
import { useCollaborationMessages } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import { slotClasses } from '@/components/ui/styles'
import { roomNotice } from '@/theme/collaboration/room'

/** Says the document stays here after leaving its room, until the person closes it. */
const emit = defineEmits<{ dismiss: [] }>()

const messages = useCollaborationMessages()
const classes = slotClasses(roomNotice())
</script>

<template>
  <div role="status" data-test-id="left-room-notice" :class="classes.root">
    <icon-hugeicons-log-out aria-hidden="true" :class="classes.icon" />
    <div :class="classes.text">
      <span :class="classes.title">{{ messages.leftRoomTitle }}</span>
      <span :class="classes.description">{{ messages.leftRoomDescription }}</span>
    </div>
    <IconButton data-test-id="left-room-dismiss" :label="messages.dismiss" @click="emit('dismiss')">
      <icon-hugeicons-x class="size-3.5" />
    </IconButton>
  </div>
</template>
