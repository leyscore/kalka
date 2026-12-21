import { computed, ref, watch, type ComputedRef, type Ref } from 'vue'

import { useCollaborationMessages } from '@kalka/vue'

import { useCollabState } from '@/app/collab/context'
import { serverAccount, serverSessionExpired } from '@/app/collab/server/account'
import type { ServerDocument, ServerLinkRole } from '@/app/collab/server/api'
import {
  canChooseLinkRole,
  fetchServerDocument,
  isServerRoom,
  serverDocumentLink,
  setServerDocumentLinkRole
} from '@/app/collab/server/documents'
import { useActiveEditorStoreRef } from '@/app/editor/active-store'
import { toast } from '@/app/shell/ui'

/** The Kalka server's side of the Share panel: the file on screen there, and who may change it. */
export function useServerFile(panelOpen: Readonly<Ref<boolean>>) {
  const room = useCollabState()
  const store = useActiveEditorStoreRef()
  const messages = useCollaborationMessages()

  /** The server the person is signed in to, where a file can go. */
  const serverName = computed(() =>
    serverSessionExpired.value ? null : (serverAccount.value?.serverName ?? null)
  )
  /** The file on screen, when a server keeps it. */
  const documentId = computed(() => {
    const { roomId } = room.value
    return roomId !== null && isServerRoom(roomId) ? roomId : null
  })
  /** Its web address, to send to a teammate; null in the desktop app, which has none. */
  const serverLink = computed(() =>
    documentId.value === null
      ? null
      : serverDocumentLink(documentId.value, store.value?.state.documentName ?? '')
  )

  /** What the server last answered, which may be about a file another tab shows. */
  const answer = ref<ServerDocument | null>(null)
  const document: ComputedRef<ServerDocument | null> = computed(() =>
    answer.value?.id === documentId.value ? answer.value : null
  )
  const linkRole = computed<ServerLinkRole>(() => document.value?.linkRole ?? 'edit')

  async function readDocument(id: string): Promise<void> {
    try {
      answer.value = await fetchServerDocument(id)
    } catch (error) {
      console.warn('[Kalka server] Could not read the file', error)
    }
  }
  // Someone else may have changed how the file is shared since the panel was last open.
  watch(
    () => (panelOpen.value ? documentId.value : null),
    (id) => {
      if (id !== null) void readDocument(id)
    },
    { immediate: true }
  )

  async function setLinkRole(role: ServerLinkRole): Promise<void> {
    if (documentId.value === null || role === linkRole.value) return
    try {
      answer.value = await setServerDocumentLinkRole(documentId.value, role)
    } catch (error) {
      console.error('[Kalka server]', error)
      toast.error(messages.value.shareLinkRoleFailed)
    }
  }

  return {
    serverName,
    documentId,
    inServerRoom: computed(() => documentId.value !== null),
    serverLink,
    linkRole,
    canChangeLinkRole: computed(() => document.value !== null && canChooseLinkRole(document.value)),
    setLinkRole
  }
}
