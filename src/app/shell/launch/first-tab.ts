import { upperFirst } from 'es-toolkit'
import type { LocationQuery, RouteLocationNormalizedLoaded } from 'vue-router'

import { collaborationMessages } from '@kalka/vue'

import { serverAccount } from '@/app/collab/server/account'
import { normalizeServerURL } from '@/app/collab/server/api'
import { openServerDocumentById } from '@/app/collab/server/documents'
import type { RoomSession } from '@/app/collab/session'
import { openDemoDocument } from '@/app/demo/document'
import { filesListFromPath } from '@/app/home/files-route'
import { notificationMessages } from '@/app/i18n/notifications'
import { isWelcomePath } from '@/app/onboarding/route'
import { offerWelcomeOnFirstRun } from '@/app/onboarding/welcome'
import { appRuntimeConfig } from '@/app/runtime/config'
import { settingsSectionFromPath } from '@/app/settings/route'
import { focusNodeWhenReady } from '@/app/shell/address/sync'
import { toast } from '@/app/shell/ui'
import { activeTab, createHomeTab, createTab, tabCount, type Tab } from '@/app/tabs'
import { isTauri } from '@/app/tauri/env'
import { teamPageFromPath } from '@/app/team/route'
import { IS_BROWSER } from '@/constants'

type OpenedAddress = RouteLocationNormalizedLoaded

/** Joins the room of a pasted link or id; false when it is not one. */
export type JoinRoom = (room: string) => boolean

/** What the address said when the window opened, before anything rewrites it. */
export interface WindowStart {
  /** No tab was open yet: the first one is this launch's to choose, and to replace. */
  empty: boolean
  /** Opened from Kalka Cloud to work on a file: the file comes first, the rest can wait. */
  fromCloud: boolean
}

function text(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

/** What the tab is called until the server document brings its own name. */
function nameFromSlug(slug: string): string {
  return upperFirst(slug.replaceAll('-', ' ').trim()) || collaborationMessages.get().sharedFile
}

/**
 * Opens the server document an address names. A link says which server it is on (`?server=`), so
 * someone who is not signed in knows where to sign in.
 */
export function openDesign(id: string, slug: string, query: LocationQuery): RoomSession | null {
  const server = text(query.server)
  return openServerDocumentById(id, nameFromSlug(slug), server ? normalizeServerURL(server) : null)
}

/** Opens the document of a `/design` address, on the layer `?node-id=` names. */
function openLinkedDesign({ params, query }: OpenedAddress): boolean {
  const id = text(params.id)
  const session = id ? openDesign(id, text(params.slug) ?? '', query) : null
  if (!session) return false
  const layer = text(query['node-id'])
  if (layer) focusNodeWhenReady(session, layer)
  return true
}

/** Joins the room of a `/share` address, in a tab of its own so nothing editable shows before it. */
function openLinkedRoom({ params }: OpenedAddress, joinRoom: JoinRoom): boolean {
  const room = text(params.roomId)
  if (!room) return false
  if (joinRoom(room)) return true
  toast.error(collaborationMessages.get().invalidRoomLink)
  return false
}

/** One of Home's own lists of files, or a page of the team. */
function namesHomeList(path: string): boolean {
  return filesListFromPath(path) !== null || teamPageFromPath(path) !== null
}

/** Home, and what opens over it: Settings and the welcome. */
function namesHome(path: string): boolean {
  return (
    path === '/' ||
    isWelcomePath(path) ||
    settingsSectionFromPath(path) !== null ||
    namesHomeList(path)
  )
}

/** Kalka Cloud serves the app at the address of the server it signed in to. */
function servedByOwnServer(): boolean {
  const account = serverAccount.value
  return IS_BROWSER && account !== null && new URL(account.url).origin === window.location.origin
}

/** The web editor starts on a document, unless there are files to show or the address asks for them. */
function startsOnHome({ path, meta }: OpenedAddress): boolean {
  if (appRuntimeConfig.test || meta.demo || !namesHome(path)) return false
  return isTauri() || appRuntimeConfig.recentFiles || namesHomeList(path) || servedByOwnServer()
}

function openFirstTab(address: OpenedAddress, joinRoom: JoinRoom): Tab {
  const linked = openLinkedDesign(address) || openLinkedRoom(address, joinRoom)
  if (linked && activeTab.value) return activeTab.value
  return startsOnHome(address) ? createHomeTab() : createTab()
}

async function openDemo(tab: Tab, address: OpenedAddress): Promise<void> {
  try {
    await openDemoDocument(tab.store, { fixture: 'fixture' in address.query })
  } catch (failure) {
    console.error('[Demo] Could not open the demo document:', failure)
    const error = failure instanceof Error ? failure.message : String(failure)
    toast.error(notificationMessages.get().openFileFailed({ name: 'Demo', error }))
  }
}

/** Someone who came for Settings, by its address or a server link, gets the welcome next time. */
function cameForSettings(path: string): boolean {
  if (settingsSectionFromPath(path) !== null) return true
  return IS_BROWSER && new URLSearchParams(window.location.search).has('kalka-server')
}

/**
 * Opens the window on the document its address names, on the demo, or on Home or a new document,
 * and offers the welcome on a first run. A window that already has tabs keeps them.
 */
export function openFirstScreen(address: OpenedAddress, joinRoom: JoinRoom): WindowStart {
  const start: WindowStart = {
    empty: tabCount() === 0,
    fromCloud: IS_BROWSER && window.location.hash.includes('kalka-server=')
  }
  const tab = activeTab.value ?? openFirstTab(address, joinRoom)
  if (!start.empty || appRuntimeConfig.test) return start
  if (address.meta.demo) void openDemo(tab, address)
  else if (namesHome(address.path) && !cameForSettings(address.path) && !start.fromCloud)
    offerWelcomeOnFirstRun()
  return start
}
