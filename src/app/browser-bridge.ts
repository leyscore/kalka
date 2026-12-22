import type { ChatTransport, UIMessage } from 'ai'

import type { CollabReturn } from '@/app/collab/context'
import { useCollabIdentity } from '@/app/collab/identity'
import type { EditorStore } from '@/app/editor/session/create'
import {
  createNavigationBenchmarkHooks,
  type NavigationBenchmarkHooks
} from '@/app/performance/navigation/hooks'
import { appRuntimeConfig } from '@/app/runtime/config'
import { IS_BROWSER } from '@/constants'

/** Collaboration as end-to-end tests drive it, without the Share panel. */
function collabHooks(collab: CollabReturn, joinRoom: (roomId: string) => boolean) {
  const { disconnect, updateCursor, updateSelection, room } = collab
  return {
    disconnect,
    updateCursor,
    updateSelection,
    setLocalName: useCollabIdentity().setName,
    /** Joins a room in a tab of its own, as pasting its link does. */
    connect: joinRoom,
    /** Puts the active tab's document into the room, as Share does. */
    share(roomId: string) {
      collab.shareCurrentDoc(roomId)
    },
    status: () => room.value.status,
    peerCount: () => room.value.peers.length,
    peerSelections: () => room.value.peers.map(({ selection }) => selection)
  }
}

type AutomationHandler = (store: EditorStore, command: string, args: unknown) => Promise<unknown>

/** What only tests and the benchmark use. The first three are set from the test's own side. */
interface KalkaTestHooks {
  savedOpen?: Window['open']
  mockHandle?: FileSystemFileHandle
  writeCount?: () => number
  navigation?: NavigationBenchmarkHooks
  collab?: ReturnType<typeof collabHooks>
  /** Sends a request through the MCP bridge's command handler, as an MCP client's call arrives. */
  automation?: (command: string, args: unknown) => Promise<unknown>
}

type ChatTransportFactory = () => ChatTransport<UIMessage>

/** `window.kalka`: the running app, for tests and for scripts in the browser's console. */
export interface KalkaWindowAPI {
  /** The document in the active tab. */
  getStore?: () => EditorStore
  openFile?: (path: string) => Promise<void>
  setChatTransport?: (factory: ChatTransportFactory) => void
  test?: KalkaTestHooks
}

let activeStore: EditorStore | undefined

function getActiveStore(): EditorStore {
  if (activeStore) return activeStore
  throw new Error('Kalka store not initialized')
}

/** Adds to `window.kalka`, keeping what a test put there before the app started. */
function expose(added: KalkaWindowAPI): void {
  window.kalka = Object.assign(window.kalka ?? {}, added)
}

function exposeForTests(added: KalkaTestHooks): void {
  expose({ test: Object.assign(window.kalka?.test ?? {}, added) })
}

/** Whether this page was opened by a test, whose hooks never ship in a build. */
const isTestPage = () => IS_BROWSER && import.meta.env.DEV && appRuntimeConfig.test

/** Points `window.kalka` at the document of the tab that became active. */
export function setKalkaStore(store: EditorStore): void {
  activeStore = store
  if (!IS_BROWSER) return
  expose({ getStore: window.kalka?.getStore ?? getActiveStore })
  if (!appRuntimeConfig.navigationBenchmark) return
  exposeForTests({ navigation: createNavigationBenchmarkHooks(store) })
}

export function exposeCollaborationActions(
  collab: CollabReturn,
  joinRoom: (roomId: string) => boolean
): void {
  if (isTestPage()) exposeForTests({ collab: collabHooks(collab, joinRoom) })
}

/** Test runs send MCP requests the way the bridge delivers them, without a separate server. */
export function exposeAutomationRequests(handle: AutomationHandler): void {
  if (!isTestPage()) return
  exposeForTests({ automation: async (command, args) => handle(getActiveStore(), command, args) })
}

export function exposeChatTransportOverride(
  setChatTransport: (factory: ChatTransportFactory) => void
): void {
  expose({ setChatTransport })
}

export function setKalkaOpenFileHandler(openFile: (path: string) => Promise<void>): void {
  expose({ openFile })
}
