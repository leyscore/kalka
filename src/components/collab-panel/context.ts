import {
  computed,
  inject,
  onScopeDispose,
  provide,
  proxyRefs,
  ref,
  watch,
  type InjectionKey,
  type ShallowUnwrapRef
} from 'vue'

import { useCollaborationMessages } from '@kalka/vue'

import { useCollabInjected, useRoomView } from '@/app/collab/context'
import { useCollabIdentity } from '@/app/collab/identity'
import { useJoinRoom } from '@/app/collab/join'
import type { ServerLinkRole } from '@/app/collab/server/api'
import { serverDocumentLink, shareToServer } from '@/app/collab/server/documents'
import { sharePanelOpen } from '@/app/collab/share-panel'
import { useDocumentViewOnly } from '@/app/collab/view-only'
import { useActiveEditorStoreRef } from '@/app/editor/active-store'
import { toast } from '@/app/shell/ui'
import { useLinkCopy } from '@/components/collab-room/useLinkCopy'
import { getShareURL } from '@/constants'

import { useServerFile } from './server-file'

/** The Share panel: what its sections read of the room on screen, and what they do to it. */
function createCollabPanel() {
  const collab = useCollabInjected()
  const room = useRoomView()
  const identity = useCollabIdentity()
  const store = useActiveEditorStoreRef()
  const messages = useCollaborationMessages()
  const openRoomFrom = useJoinRoom()
  const { copied, copyLink } = useLinkCopy()

  const popoverOpen = sharePanelOpen
  const close = () => {
    popoverOpen.value = false
  }
  onScopeDispose(close)
  const serverFile = useServerFile(popoverOpen)

  const nameDraft = ref('')
  // A generated name is only a suggestion, so it shows as the field's placeholder instead.
  watch(
    popoverOpen,
    (open) => {
      if (open) nameDraft.value = identity.hasChosenName.value ? identity.name.value : ''
    },
    { immediate: true }
  )
  function saveName(): void {
    const name = nameDraft.value.trim()
    if (name && name !== identity.name.value) identity.setName(name)
  }

  const shareURL = computed(() => (room.value.roomId ? getShareURL(room.value.roomId) : ''))

  /** Puts the file in a live room, with its link ready to send. */
  function share(): void {
    if (!collab) return
    saveName()
    const roomId = collab.shareCurrentDoc()
    if (!roomId) return
    copyLink(getShareURL(roomId))
    close()
  }

  /** How a file will be shared on the server, chosen before it goes there. */
  const linkRoleDraft = ref<ServerLinkRole>('edit')

  /** Puts the file on the signed-in server, with its link ready to send where it has one. */
  async function shareOnServer(): Promise<void> {
    const file = store.value
    const server = serverFile.serverName.value
    if (!file || server === null) return
    saveName()
    close()
    try {
      const { roomId } = await shareToServer(file, linkRoleDraft.value)
      const link = serverDocumentLink(roomId, file.state.documentName)
      if (link === null) toast.info(messages.value.serverRoomSaved({ server }))
      else copyLink(link, messages.value.serverSavedLinkCopied({ server }))
    } catch (error) {
      console.error('[Kalka server]', error)
      toast.error(messages.value.serverShareFailed)
    }
  }

  const joinInput = ref('')
  const joinError = ref(false)
  // The complaint is about what was typed, so it goes once that changes.
  watch(joinInput, () => {
    joinError.value = false
  })
  function join(): void {
    saveName()
    joinError.value = !openRoomFrom(joinInput.value)
    if (joinError.value) return
    joinInput.value = ''
    close()
  }

  return {
    ...serverFile,
    messages,
    room,
    ownName: identity.name,
    popoverOpen,
    /** The room's role wins over the account's: a file shared to view makes an editor a viewer. */
    viewOnly: useDocumentViewOnly(),
    nameDraft,
    saveName,
    shareURL,
    share,
    linkRoleDraft,
    shareOnServer,
    copied,
    copyLink,
    joinInput,
    joinError,
    join,
    leave() {
      collab?.disconnect()
      close()
    }
  }
}

export type CollabPanelContext = ShallowUnwrapRef<ReturnType<typeof createCollabPanel>>

const COLLAB_PANEL_KEY: InjectionKey<CollabPanelContext> = Symbol('CollabPanelContext')

export function provideCollabPanel(): CollabPanelContext {
  const panel = proxyRefs(createCollabPanel())
  provide(COLLAB_PANEL_KEY, panel)
  return panel
}

export function useCollabPanelContext(): CollabPanelContext {
  const panel = inject(COLLAB_PANEL_KEY)
  if (!panel) throw new Error('The sections of the Share panel only work inside CollabPanel')
  return panel
}
