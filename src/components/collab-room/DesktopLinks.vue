<script setup lang="ts">
import { computed } from 'vue'

import { useCollaborationMessages, vTestId } from '@kalka/vue'

import { slotClasses } from '@/components/ui/styles'
import { roomLinks } from '@/theme/collaboration/room'

/** Hands the room to the desktop app, and says where to get it for someone without it. */
const { place, openURL, downloadURL } = defineProps<{
  /** Under the room's own screen, or in the Share panel. */
  place: 'screen' | 'panel'
  /** The `kalka://join` link to the room. */
  openURL: string
  downloadURL: string | null
}>()

const messages = useCollaborationMessages()
const classes = computed(() => slotClasses(roomLinks({ place })))
const testId = computed(() => (place === 'screen' ? 'room-screen' : 'collab'))
</script>

<template>
  <p :class="classes.root">
    <a :href="openURL" :class="classes.link" v-test-id="`${testId}-open-desktop`">
      {{ messages.openInDesktopApp }}
    </a>
    <a
      v-if="downloadURL"
      :href="downloadURL"
      :class="classes.link"
      target="_blank"
      rel="noopener noreferrer"
      v-test-id="`${testId}-download-desktop`"
    >
      {{ messages.downloadDesktopApp }}
    </a>
  </p>
</template>
