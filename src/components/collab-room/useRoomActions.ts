import { partition } from 'es-toolkit/array'
import { computed } from 'vue'

import { useViewportKind } from '@kalka/vue'

import { useCollabInjected, useRoomView } from '@/app/collab/context'
import { useCollabIdentity } from '@/app/collab/identity'
import { roomLinkURL } from '@/app/collab/room/links'
import { showsRoomDocument, type PendingRoomStatus } from '@/app/collab/room/status'
import { serverAccount } from '@/app/collab/server/account'
import { isServerRoom, linkedServers } from '@/app/collab/server/documents'
import { linkedServerURL } from '@/app/collab/server/links'
import { openSettings } from '@/app/settings/open'
import { DESKTOP_DOWNLOAD_URL, getShareURL, IS_BROWSER, IS_TAURI } from '@/constants'

import { useLinkCopy } from './useLinkCopy'

/** The room of the tab on screen, as its own screens show it, and what they let a person do. */
export function useRoomActions() {
  const collab = useCollabInjected()
  const room = useRoomView()
  const identity = useCollabIdentity()
  const { isMobile } = useViewportKind()
  const { copied, copyLink } = useLinkCopy()

  /** What the room waits on; null once the editor can show its document. */
  const pendingStatus = computed<PendingRoomStatus | null>(() => {
    const { status } = room.value
    return status === null || showsRoomDocument(status) ? null : status
  })
  const peers = computed(() => {
    const [holders, waiting] = partition(room.value.peers, (peer) => peer.hasFile)
    return {
      sender: holders.at(0)?.name ?? null,
      waiting: waiting.map((peer) => peer.name)
    }
  })

  const serverRoomId = computed(() => {
    const { roomId } = room.value
    return roomId !== null && isServerRoom(roomId) ? roomId : null
  })
  /** The address of the server that a link to this document named. */
  const linkedServer = computed(() => {
    const { roomId } = room.value
    return roomId === null ? null : (linkedServers.value.get(roomId) ?? null)
  })
  /** Who keeps a server document: the signed-in server by name, any other by its address. */
  const serverName = computed(() => {
    if (serverRoomId.value === null) return null
    const account = serverAccount.value
    const address = linkedServer.value
    if (account && (address === null || address === account.url)) return account.serverName
    return address === null ? null : new URL(address).host
  })

  /**
   * Opens the room in the desktop app. Only a browser on a computer can hand it over, and only a
   * live room: the link knows nothing of server documents.
   */
  const desktopLink = computed(() => {
    const { roomId } = room.value
    const inDesktopBrowser = IS_BROWSER && !IS_TAURI && !isMobile.value
    if (!inDesktopBrowser || roomId === null || serverRoomId.value !== null) return null
    return roomLinkURL(roomId)
  })

  return {
    ownName: identity.name,
    pendingStatus,
    pending: computed(() => pendingStatus.value !== null),
    leftRoom: computed(() => collab?.leftRoom.value ?? false),
    /** Who the file is coming from, while it is on its way. */
    sender: computed(() => peers.value.sender),
    /** People in the room who have no file to show either. */
    othersWaiting: computed(() => peers.value.waiting),
    serverName,
    desktopLink,
    /** For people without the app the desktop link opens. */
    downloadURL: computed(() => (desktopLink.value === null ? null : DESKTOP_DOWNLOAD_URL)),
    copied,
    copyLink() {
      const { roomId } = room.value
      if (roomId !== null) copyLink(getShareURL(roomId))
    },
    leave: () => collab?.disconnect(),
    rename: identity.setName,
    dismissLeftRoomNote: () => collab?.dismissLeftRoomNote(),
    /** Settings › Server, ready for the server this document is on. */
    signIn() {
      const address = linkedServer.value ?? serverAccount.value?.url
      if (address) linkedServerURL.value = address
      openSettings('server')
    }
  }
}
