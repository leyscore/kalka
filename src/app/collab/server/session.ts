import { ref, watch, type Ref } from 'vue'

import type { SceneGraph } from '@kalka/scene-graph'
import { collaborationMessages } from '@kalka/vue'

import type { GraphMirror } from '@/app/collab/graph-mirror'
import type { ServerRoomState } from '@/app/collab/room/status'
import { serverAccount, serverSessionExpired } from '@/app/collab/server/account'
import { ServerRequestError } from '@/app/collab/server/api'
import { bindServerComments } from '@/app/collab/server/comment-channel'
import {
  renameServerDocument,
  saveServerFile,
  takePendingVersion
} from '@/app/collab/server/documents'
import { bindServerPeer } from '@/app/collab/server/peer'
import { replaceDocumentContent } from '@/app/collab/server/version'
import type { LocalEdit } from '@/app/collab/shared-tree/edit'
import { readRoot, type SharedDocument } from '@/app/collab/shared-tree/fields'
import type { ServerRole, ServerRoomTransport } from '@/app/collab/transport/server'
import { keepRecoveryElsewhere } from '@/app/document/recovery/kept-elsewhere'
import type { EditorStore } from '@/app/editor/active-store'
import { toast } from '@/app/shell/ui'

/** What a server room asks of the server's API, which tests replace. */
export interface ServerRoomServices {
  /**
   * Takes the version uploaded outside Kalka that waits to be applied, or null when another
   * window took it or there is nothing to apply.
   */
  takePendingVersion?: (roomId: string) => Promise<SceneGraph | null>
  /** Saves the document as a Kalka file on the server. */
  saveServerFile?: (roomId: string, store: EditorStore) => Promise<void>
  /** Gives the server document its new name. */
  renameServerDocument?: (roomId: string, name: string) => Promise<void>
  /** Tells a viewer that the edit they just made was put back. */
  onViewOnlyEdit?: () => void
}

export interface ServerSessionOptions extends ServerRoomServices {
  roomId: string
  store: EditorStore
  room: ServerRoomTransport
  document: SharedDocument
  mirror: GraphMirror
  hasDocument: Readonly<Ref<boolean>>
  savedCopyLoaded: Promise<unknown>
  sendUpdate: (update: Uint8Array) => void
  /** Fills an empty room with everything this tab holds. */
  shareDocument: () => void
  /** Sends the variables that changed outside the undo history. */
  sendVariables: () => void
  personName: () => string
}

/** What a room gains when a Kalka server keeps its document. */
export interface ServerSession {
  readonly state: Readonly<Ref<ServerRoomState>>
  readonly role: Readonly<Ref<ServerRole | null>>
  /** The room's document changed: comments that waited for it go where they belong. */
  documentChanged(): void
  /** The room's document is here, so what waited to be written into it can be. */
  documentReady(): void
  /** Puts back an edit made by someone who may only look. False when they may edit. */
  putBack(edit: LocalEdit): boolean
  /** Takes the document's new name. False when this person may not rename it. */
  rename(name: string): boolean
  dispose(): void
}

/** The refusals a person can do something about: a plan, a permission, a size, a full storage. */
const SAVE_REFUSALS = new Set([402, 403, 413, 507])

/**
 * Runs the server's side of a room for one tab: what the server keeps is loaded and saved, a
 * version uploaded elsewhere is applied, and a viewer's edits are put back while their comments
 * go through the server.
 */
export function openServerSession({
  roomId,
  store,
  room,
  document,
  mirror,
  hasDocument,
  savedCopyLoaded,
  sendUpdate,
  shareDocument,
  sendVariables,
  personName,
  takePendingVersion: takeVersion = takePendingVersion,
  saveServerFile: saveFile = saveServerFile,
  renameServerDocument: renameDocument = renameServerDocument,
  onViewOnlyEdit = explainViewOnly
}: ServerSessionOptions): ServerSession {
  const state = ref<ServerRoomState>({
    loaded: false,
    settling: false,
    gone: false,
    signInNeeded: false
  })
  const role = ref<ServerRole | null>(null)
  let disposed = false
  /** Asked again after each wait: the tab can leave the room meanwhile. */
  const isOpen = () => !disposed
  const mayOnlyLook = () => room.role() === 'viewer'
  const isEmpty = () => readRoot(document.meta) === undefined

  // The server keeps the document, so this device has nothing to recover of it.
  keepRecoveryElsewhere(store.state, true)
  void store.discardRecovery()

  room.onGone(() => {
    state.value.gone = true
  })
  room.onSignInNeeded((needed) => {
    state.value.signInNeeded = needed
  })
  room.onRole((given) => {
    role.value = given
    // A viewer's tools, gestures and keys do nothing, rather than edit and be put back.
    store.setViewOnly(given === 'viewer')
  })

  /** Replaces the room's content with a version made elsewhere, as one edit for everyone. */
  function applyVersion(incoming: SceneGraph) {
    if (isEmpty()) {
      store.replaceGraph(incoming)
      shareDocument()
      return
    }
    replaceDocumentContent(store.graph, incoming)
    sendVariables()
    store.refreshVariables({ variables: store.graph.variables.keys() })
    store.undo.clear()
    store.requestRender()
  }

  /**
   * Once the server sent what it has, an editor applies the version that waits, and starts a
   * document the server has nothing of: nobody else has it, so there is no one to wait for.
   */
  async function settle(version: string | null) {
    if (!isOpen() || mayOnlyLook()) return
    state.value.settling = true
    try {
      await savedCopyLoaded
      const incoming = version && isOpen() ? await takeVersion(roomId) : null
      if (!isOpen()) return
      if (incoming) applyVersion(incoming)
      if (isEmpty()) shareDocument()
    } finally {
      state.value.settling = false
    }
  }

  // Versions are applied one after the other, and only after the server's own copy.
  let settled = Promise.resolve()
  let versionBeforeLoad: string | null = null
  function queueSettle(version: string | null) {
    settled = settled
      .then(() => settle(version))
      .catch((error: unknown) => console.warn('[Kalka server] Could not apply a version', error))
  }

  const stopPeer = bindServerPeer({
    room,
    ydoc: document.ydoc,
    sendYjsUpdate: sendUpdate,
    async saveFile() {
      try {
        await saveFile(roomId, store)
      } catch (error) {
        // The file on the server is now behind the document, and only this person can tell why.
        if (error instanceof ServerRequestError && SAVE_REFUSALS.has(error.status)) {
          toast.error(error.message)
        }
        throw error
      }
    },
    onPending(version) {
      if (state.value.loaded) queueSettle(version)
      else versionBeforeLoad = version
    },
    onLoaded() {
      state.value.loaded = true
      queueSettle(versionBeforeLoad)
      versionBeforeLoad = null
    }
  })

  const comments = bindServerComments({
    room,
    store,
    ynodes: document.nodes,
    hasDocument: () => isOpen() && hasDocument.value,
    personName,
    quietly: (write) => mirror.quietly(write)
  })

  // Signing in lets a room that was waiting for it in at once.
  const stopSignIn = watch(
    () => serverAccount.value !== null && !serverSessionExpired.value,
    (signedIn) => {
      if (signedIn) room.retryNow()
    }
  )
  // The server has the document, so there is nothing left to save here.
  const stopSaved = watch(
    () => hasDocument.value && store.hasUnsavedChanges(),
    (unsaved) => {
      if (unsaved) store.markDocumentSaved()
    },
    { immediate: true }
  )

  return {
    state,
    role,
    documentChanged: () => comments.showPending(),
    documentReady: () => comments.flush(),
    putBack(edit) {
      if (!mayOnlyLook()) return false
      const { rootId } = store.graph
      const commented = edit.changed.has(rootId) && comments.sendLocalChanges()
      mirror.revert(edit)
      comments.showPending()
      store.undo.clear()
      store.requestRender()
      if (!commented || !changesOnly(edit, rootId)) onViewOnlyEdit()
      return true
    },
    rename(name) {
      if (mayOnlyLook()) return false
      renameDocument(roomId, name).catch((error: unknown) =>
        console.warn('[Kalka server] Could not rename the file', error)
      )
      return true
    },
    dispose() {
      disposed = true
      stopSignIn()
      stopSaved()
      stopPeer()
      keepRecoveryElsewhere(store.state, false)
      store.setViewOnly(false)
    }
  }
}

/** Whether an edit did nothing but change one layer's own fields. */
function changesOnly({ changed, placed, deleted, reordered }: LocalEdit, layerId: string) {
  const structural = placed.size + deleted.size + reordered.size
  return structural === 0 && changed.size === 1 && changed.has(layerId)
}

const VIEW_ONLY_NOTICE_MS = 4000
let explainedAt = 0

/** Says why an edit was put back, once every few seconds while the person keeps trying. */
function explainViewOnly() {
  const now = Date.now()
  if (now - explainedAt < VIEW_ONLY_NOTICE_MS) return
  explainedAt = now
  const messages = collaborationMessages.get()
  // An account that may only view needs an administrator to change its role. Anyone else has a
  // file shared to view, which its author can also share to edit.
  const viewerAccount = serverAccount.value?.user.role === 'viewer'
  toast.warning(viewerAccount ? messages.serverViewOnlyEdit : messages.serverViewOnlyLinkEdit)
}
