<script setup lang="ts">
import { computed, type Component } from 'vue'
import IconEmptyFile from '~icons/hugeicons/file-01'
import IconMissingFile from '~icons/hugeicons/file-not-found'
import IconLoading from '~icons/hugeicons/loader-circle'
import IconSignIn from '~icons/hugeicons/lock-key'
import IconPeople from '~icons/hugeicons/users'
import IconOffline from '~icons/hugeicons/wifi-off-01'

import { useCollaborationMessages } from '@kalka/vue'

import { isFetchingRoom, type PendingRoomStatus } from '@/app/collab/room/status'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import { useSlotClasses } from '@/components/ui/styles'
import { roomScreen } from '@/theme/collaboration/room'

import CopyLinkButton from './CopyLinkButton.vue'
import DesktopLinks from './DesktopLinks.vue'
import RoomNameLine from './RoomNameLine.vue'

/**
 * A room tab until its document arrives: how it is getting the file, why it has none while
 * nobody who does is online, or that it cannot get it at all. Nothing here edits the document.
 */
const {
  status,
  name,
  sender = null,
  othersWaiting = [],
  serverName = null,
  desktopLink = null,
  downloadURL = null,
  copied = false
} = defineProps<{
  status: PendingRoomStatus
  /** The person's name in the room, generated until they set one. */
  name: string
  /** Who the file is coming from, once it is on its way. */
  sender?: string | null
  /** People here who wait for the file too. */
  othersWaiting?: string[]
  /** The Kalka server that keeps the document; none for a live room. */
  serverName?: string | null
  /** The `kalka://join` link, where the desktop app could open it. */
  desktopLink?: string | null
  /** Where to get that app. */
  downloadURL?: string | null
  /** The room's link was just copied. */
  copied?: boolean
}>()

const emit = defineEmits<{
  copyLink: []
  rename: [name: string]
  signIn: []
  leave: []
}>()

interface Screen {
  title: string
  description: string
  icon: Component
}

const messages = useCollaborationMessages()
const fetching = computed(() => isFetchingRoom(status))
const waiting = computed(() => status === 'waiting')
const classes = useSlotClasses(
  () => roomScreen({ working: fetching.value }),
  () => undefined
)

/** What the room is doing to get the file. */
const progress = computed(() => {
  const text = messages.value
  if (status === 'receiving' && sender) return text.receivingDescription({ name: sender })
  if (serverName) return text.serverOpeningDescription({ server: serverName })
  return status === 'looking' ? text.lookingDescription : text.connectingDescription
})

const screen = computed(() => {
  const text = messages.value
  const joining = { title: text.joiningTitle, description: progress.value, icon: IconLoading }
  const screens: Record<PendingRoomStatus, Screen> = {
    connecting: joining,
    looking: joining,
    receiving: joining,
    waiting: {
      title: text.waitingTitle,
      description: `${text.waitingDescription} ${text.waitingOpensAutomatically}`,
      icon: IconPeople
    },
    unreachable: {
      title: text.unreachableTitle,
      description: text.unreachableDescription,
      icon: IconOffline
    },
    'signed-out': {
      title: text.serverSignInToOpenTitle,
      description: serverName
        ? text.serverSignInToOpenDescription({ server: serverName })
        : text.serverSignInToOpenAnyDescription,
      icon: IconSignIn
    },
    missing: {
      title: text.serverMissingTitle,
      description: text.serverMissingDescription,
      icon: IconMissingFile
    },
    empty: {
      title: text.serverEmptyTitle,
      description: text.serverEmptyDescription,
      icon: IconEmptyFile
    }
  }
  return screens[status]
})

/** A room is left; a server's file, which nobody has to be in, is closed. */
const leave = computed(() => {
  const isFile = ['signed-out', 'missing', 'empty'].includes(status)
  return {
    label: isFile ? messages.value.serverCloseFile : messages.value.leave,
    // Alone on the screen, closing the file is the way on rather than the way out.
    variant: isFile && status !== 'signed-out' ? ('outline' as const) : ('ghost' as const)
  }
})
</script>

<template>
  <div
    role="status"
    aria-live="polite"
    :aria-busy="fetching"
    :data-status="status"
    data-test-id="room-screen"
    :class="classes.root"
  >
    <AppPlaceholder
      size="page"
      label-as="h2"
      :label="screen.title"
      :description="screen.description"
      :ui="{ label: classes.title, description: classes.description }"
    >
      <template #icon><component :is="screen.icon" :class="classes.icon" /></template>
      <template v-if="waiting" #default>
        <ul :class="classes.hints">
          <li>{{ messages.waitingAskSharer }}</li>
          <li>{{ messages.waitingCheckLink }}</li>
        </ul>
        <p
          v-if="othersWaiting.length > 0"
          data-test-id="room-others-waiting"
          :class="classes.others"
        >
          {{ messages.othersWaiting({ names: othersWaiting.join(', ') }) }}
        </p>
      </template>
      <template #action>
        <div :class="classes.actions">
          <div :class="classes.buttons">
            <CopyLinkButton
              v-if="waiting"
              :copied="copied"
              :label="messages.copyLink"
              variant="outline"
              color="neutral"
              data-test-id="room-screen-copy-link"
              @click="emit('copyLink')"
            />
            <AppButton
              v-else-if="status === 'signed-out'"
              variant="solid"
              color="primary"
              data-test-id="room-screen-sign-in"
              @click="emit('signIn')"
            >
              {{ messages.serverSignIn }}
            </AppButton>
            <AppButton
              :variant="leave.variant"
              color="neutral"
              data-test-id="room-screen-leave"
              @click="emit('leave')"
            >
              {{ leave.label }}
            </AppButton>
          </div>
          <template v-if="waiting">
            <RoomNameLine :name="name" @rename="emit('rename', $event)" />
            <DesktopLinks
              v-if="desktopLink"
              place="screen"
              :openURL="desktopLink"
              :downloadURL="downloadURL"
            />
          </template>
        </div>
      </template>
    </AppPlaceholder>
  </div>
</template>
