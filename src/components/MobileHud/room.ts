import { useClipboard } from '@vueuse/core'
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { useAvatar } from '@/app/collab/avatar'
import { serverAccount } from '@/app/collab/server/account'
import { isServerRoom } from '@/app/collab/server/documents'
import { DEFAULT_COLLAB_STATE, useCollabInjected } from '@/app/collab/use'
import { useActiveEditorStoreRef } from '@/app/editor/active-store'
import { useNotificationMessages } from '@/app/i18n/notifications'
import { presenceOf, renameAgent } from '@/app/presence/registry'
import type { FollowTarget } from '@/app/presence/types'
import { toast } from '@/app/shell/ui'
import { roomStatusText } from '@/components/collab-room/statusText'
import { presenceRows } from '@/components/presence/rows'
import { getShareURL } from '@/constants'

/** The room the document is shared in, as a phone shows it: its people, its state, its link. */
export function useMobileRoom() {
  const collab = useCollabInjected()
  // Presence is kept per tab, and the editor store that components inject stands for whichever
  // tab is active, so the tab's own store is the one to ask.
  const tab = useActiveEditorStoreRef()
  const avatar = useAvatar()
  const { common, collaboration } = useI18n()

  const state = computed(() => collab?.state.value ?? DEFAULT_COLLAB_STATE)
  const peers = computed(() => collab?.remotePeers.value ?? [])

  /** You first, then everyone else in the room, each with the agents they run. */
  const people = computed(() => {
    const store = tab.value
    const you = {
      name: state.value.localName,
      color: state.value.localColor,
      picture: avatar.url.value,
      agents: store ? presenceOf(store).agents.value : []
    }
    return presenceRows(you, peers.value, (pageId) => store?.graph.getNode(pageId)?.name)
  })

  const peopleLabel = computed(() => {
    const names = people.value.map(({ name }) => name || common.value.you)
    return `${collaboration.value.inThisRoom}: ${names.join(', ')}`
  })

  const statusText = computed(() => {
    const { status, roomId } = state.value
    if (!status) return ''
    const server = roomId && isServerRoom(roomId) ? serverAccount.value?.serverName : null
    return roomStatusText(collaboration.value, status, peers.value.length, server ?? null)
  })

  return {
    state,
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
    const room = collab?.state.value.roomId ?? collab?.shareCurrentDoc()
    if (!room) return
    void copy(getShareURL(room))
    toast.info(notifications.value.linkCopied)
  }
}
