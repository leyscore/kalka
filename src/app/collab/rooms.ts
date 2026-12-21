import { computed, shallowReactive, shallowRef, watch } from 'vue'

import { generateRoomId } from '@/app/collab/awareness'
import { isRoomId } from '@/app/collab/room/id'
import type { RoomSession, RoomSessionOptions } from '@/app/collab/session'
import type { JoinCollabRoom } from '@/app/collab/transport'
import type { EditorStore } from '@/app/editor/active-store'
import { activeTab, allTabs, closeTab, createTab, getTabForStore, switchTab } from '@/app/tabs'

/**
 * The room each tab is in, by the tab's store. A room is a document: Share puts a tab's own
 * document into a new room, and joining always opens a tab. Each room lives as long as its tab,
 * on screen or not, so several stay in sync at once.
 */
const rooms = shallowReactive(new Map<EditorStore, RoomSession>())

/** Tabs that joined a room and left it, and now hold a local copy of its document. */
const localCopies = shallowReactive(new Set<EditorStore>())

export const activeRoom = computed(() => {
  const store = activeTab.value?.store
  return store && rooms.get(store)
})

export const activeTabLeftRoom = computed(() => {
  const store = activeTab.value?.store
  return store !== undefined && localCopies.has(store)
})

export function roomForStore(store: EditorStore): RoomSession | undefined {
  return rooms.get(store)
}

export function roomById(roomId: string): RoomSession | undefined {
  return [...rooms.values()].find((room) => room.roomId === roomId)
}

/**
 * A tab's document in a new room, or the room the tab is already in. A Kalka server's `transport`
 * makes it a server document; without one the room goes from peer to peer.
 */
export function shareDocument(
  store: EditorStore,
  roomId = generateRoomId(),
  transport?: JoinCollabRoom
): RoomSession {
  const current = rooms.get(store)
  if (current) return current
  const room = enterRoom({ roomId, store, origin: 'shared', joinRoom: transport })
  room.shareDocument()
  return room
}

export interface JoinRoomOptions {
  /** The new tab's name until the room's document says its own. */
  tabName: string
  transport?: JoinCollabRoom
}

/**
 * Opens a room in a new tab, which shows a waiting screen until the document arrives, or goes to
 * the tab the room is already open in. Null when `roomId` cannot be a room's.
 */
export function joinRoom(
  roomId: string,
  { tabName, transport }: JoinRoomOptions
): RoomSession | null {
  if (!isRoomId(roomId)) return null
  const open = roomById(roomId)
  if (open) {
    const tab = getTabForStore(open.store)
    if (tab) switchTab(tab.id)
    return open
  }
  const { store } = createTab()
  store.state.documentName = tabName
  return enterRoom({ roomId, store, origin: 'joined', joinRoom: transport })
}

/**
 * Leaves a room. The tab that shared it still has its document. A tab that joined keeps what it
 * received as a local, unsaved copy; if nothing came, there is nothing to keep and it closes.
 */
export function leaveRoom(room: RoomSession): void {
  const received = room.hasDocument.value
  endRoom(room)
  const tab = room.origin === 'joined' ? getTabForStore(room.store) : undefined
  if (!tab) return
  if (received) localCopies.add(room.store)
  else void closeTab(tab.id, 'discard')
}

export function dismissLeftRoomNote(store: EditorStore): void {
  localCopies.delete(store)
}

function enterRoom(options: RoomSessionOptions): RoomSession {
  const room = openWhenLoaded(options)
  rooms.set(options.store, room)
  localCopies.delete(options.store)
  return room
}

function endRoom(room: RoomSession) {
  room.dispose()
  rooms.delete(room.store)
}

// Closing a tab leaves its room.
watch(allTabs, () => {
  for (const room of rooms.values()) if (!getTabForStore(room.store)) endRoom(room)
  for (const store of localCopies) if (!getTabForStore(store)) localCopies.delete(store)
})

/**
 * A room's session before its code is there: Yjs and the peer transports load with the first room
 * rather than with the app. Meanwhile the room is connecting, where the pointer is does not
 * matter, and sharing the document waits.
 */
function openWhenLoaded(options: RoomSessionOptions): RoomSession {
  const { roomId, store, origin } = options
  const loaded = shallowRef<RoomSession>()
  let shareOnceLoaded = false
  let left = false

  void import('@/app/collab/session').then(({ openRoomSession }) => {
    if (left) return undefined
    loaded.value = openRoomSession(options)
    if (shareOnceLoaded) loaded.value.shareDocument()
    return undefined
  })

  return {
    roomId,
    store,
    origin,
    peers: computed(() => loaded.value?.peers.value ?? []),
    status: computed(() => loaded.value?.status.value ?? 'connecting'),
    hasDocument: computed(() => loaded.value?.hasDocument.value ?? false),
    serverRole: computed(() => loaded.value?.serverRole.value ?? null),
    updateCursor: (x, y, pageId) => loaded.value?.updateCursor(x, y, pageId),
    updateSelection: (ids) => loaded.value?.updateSelection(ids),
    shareDocument() {
      if (loaded.value) loaded.value.shareDocument()
      else shareOnceLoaded = true
    },
    dispose() {
      left = true
      loaded.value?.dispose()
    }
  }
}
