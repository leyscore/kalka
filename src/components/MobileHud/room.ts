import { useClipboard } from '@vueuse/core'
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { useCollabInjected, useRoomView } from '@/app/collab/context'
import { serverAccount } from '@/app/collab/server/account'
import { isServerRoom } from '@/app/collab/server/documents'
import { useActiveEditorStoreRef } from '@/app/editor/active-store'
import { useNotificationMessages } from '@/app/i18n/notifications'
import { renameAgent } from '@/app/presence/registry'
import type { FollowTarget } from '@/app/presence/types'
import { toast } from '@/app/shell/ui'
import { roomStatusText } from '@/components/collab-room/statusText'
import { presenceRows } from '@/components/presence/rows'
import { usePresenceSelf } from '@/components/presence/self'
import { getShareURL } from '@/constants'

/** The room the document is shared in, as a phone shows it: its people, its state, its link. */
export function useMobileRoom() {
  const collab = useCollabInjected()
  const room = useRoomView()
  const self = usePresenceSelf()
  const tab = useActiveEditorStoreRef()
  const { common, collaboration } = useI18n()

  /** You first, then everyone else in the room, each with the agents they run. */
  const people = computed(() =>
    presenceRows(self.value, room.value.peers, (id) => tab.value?.graph.getNode(id)?.name)
  )

  const peopleLabel = computed(() => {
    const names = people.value.map(({ name }) => name || common.value.you)
    return `${collaboration.value.inThisRoom}: ${names.join(', ')}`
  })

  const statusText = computed(() => {
    const { status, roomId, peers } = room.value
    if (!status) return ''
    const server = roomId && isServerRoom(roomId) ? serverAccount.value?.serverName : null
    return roomStatusText(collaboration.value, status, peers.length, server ?? null)
  })

  return {
    room,
    people,
    peopleLabel,
    statusText,
    following: computed(() => collab?.following.value ?? null),
    follow: (target: FollowTarget | null) => collab?.follow(target),
    leave: () => collab?.disconnect(),
    rename: (agentId: string, name: string) => {
      if (tab.value) renameAgent(tab.value, agentId, name)
    }
  }
}

/** Copies the room's link; a document in no room is shared first, never a room it opened. */
export function useShareLink() {
  const collab = useCollabInjected()
  const notifications = useNotificationMessages()
  const { copy } = useClipboard()

  return () => {
    const room = collab?.room.value.roomId ?? collab?.shareCurrentDoc()
    if (!room) return
    void copy(getShareURL(room))
    toast.info(notifications.value.linkCopied)
  }
}
