import { computed, shallowRef, watch } from 'vue'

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
 *
 * Every change replaces the map, as it does the set below. Reading a key of a reactive one would
 * make Vue keep that store, and so its whole document, after its tab closes.
 */
const rooms = shallowRef<ReadonlyMap<EditorStore, RoomSession>>(new Map())

/** Tabs that joined a room and left it, and now hold a local copy of its document. */
const localCopies = shallowRef<ReadonlySet<EditorStore>>(new Set())

function setRoom(store: EditorStore, room: RoomSession | null): void {
  const next = new Map(rooms.value)
  if (room) next.set(store, room)
  else next.delete(store)
  rooms.value = next
}

function markLocalCopy(store: EditorStore, isCopy: boolean): void {
  if (isLocalCopy(store) === isCopy) return
  const next = new Set(localCopies.value)
  if (isCopy) next.add(store)
  else next.delete(store)
  localCopies.value = next
}

export function roomForStore(store: EditorStore | undefined): RoomSession | undefined {
  return store && rooms.value.get(store)
}

/** Whether what a tab shows is only a copy of the room it left. */
const isLocalCopy = (store: EditorStore | undefined) => !!store && localCopies.value.has(store)

export const activeRoom = computed(() => roomForStore(activeTab.value?.store))
export const activeTabLeftRoom = computed(() => isLocalCopy(activeTab.value?.store))

export function roomById(roomId: string): RoomSession | undefined {
  return [...rooms.value.values()].find((room) => room.roomId === roomId)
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
  const current = rooms.value.get(store)
  if (current) return current
  const room = enterRoom({ roomId, store, joined: false, joinRoom: transport })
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
export function joinRoom(roomId: string, options: JoinRoomOptions): RoomSession | null {
  if (!isRoomId(roomId)) return null
  const open = roomById(roomId)
  if (open) {
    const tab = getTabForStore(open.store)
    if (tab) switchTab(tab.id)
    return open
  }
  const { store } = createTab()
  store.state.documentName = options.tabName
  return enterRoom({ roomId, store, joined: true, joinRoom: options.transport })
}

/**
 * Leaves a room. The tab that shared it still has its document. A tab that joined keeps what it
 * received as a local, unsaved copy; if nothing came, there is nothing to keep and it closes.
 */
export function leaveRoom(room: RoomSession): void {
  const received = room.hasDocument.value
  endRoom(room)
  const tab = room.joined ? getTabForStore(room.store) : undefined
  if (!tab) return
  if (received) markLocalCopy(room.store, true)
  else void closeTab(tab.id, 'discard')
}

export function dismissLeftRoomNote(store: EditorStore): void {
  markLocalCopy(store, false)
}

function enterRoom(options: RoomSessionOptions): RoomSession {
  const room = openWhenLoaded(options)
  setRoom(options.store, room)
  markLocalCopy(options.store, false)
  return room
}

function endRoom(room: RoomSession) {
  room.dispose()
  setRoom(room.store, null)
}

// Closing a tab leaves its room.
watch(allTabs, () => {
  for (const room of rooms.value.values()) if (!getTabForStore(room.store)) endRoom(room)
  for (const store of localCopies.value) if (!getTabForStore(store)) markLocalCopy(store, false)
})

/**
 * A room's session before its code is there: Yjs and the peer transports load with the first room
 * rather than with the app. Meanwhile the room is connecting, where the pointer is does not
 * matter, and sharing the document waits.
 */
function openWhenLoaded(options: RoomSessionOptions): RoomSession {
  const { roomId, store, joined } = options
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
    joined,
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
