import { collaborationMessages } from '@kalka/vue'

import { serverAccount } from '@/app/collab/server/account'
import { openServerDocumentById } from '@/app/collab/server/documents'
import type { RoomSession } from '@/app/collab/session'
import { openDemoDocument } from '@/app/demo/document'
import { notificationMessages } from '@/app/i18n/notifications'
import { offerWelcomeOnFirstRun } from '@/app/onboarding/welcome'
import { appRuntimeConfig } from '@/app/runtime/config'
import { focusNodeWhenReady } from '@/app/shell/address/sync'
import { toast } from '@/app/shell/ui'
import { activeTab, createHomeTab, createTab, tabCount, type Tab } from '@/app/tabs'
import { isTauri } from '@/app/tauri/env'
import { IS_BROWSER } from '@/constants'

import type { DesignLink, LaunchRequest } from './request'

/** Shown in the tab until the server document brings its own name. */
function nameFromSlug(slug: string): string {
  const words = slug.replaceAll('-', ' ').trim()
  if (!words) return collaborationMessages.get().sharedFile
  return words.charAt(0).toLocaleUpperCase() + words.slice(1)
}

/** A server document's address opens it, and shows the layer it names once that arrives. */
export function openDesign({ id, slug, node, server }: DesignLink): RoomSession | null {
  const session = openServerDocumentById(id, nameFromSlug(slug), server)
  if (session && node) focusNodeWhenReady(session, node)
  return session
}

/** Kalka Cloud serves the app at the address of the server it signed in to: Home comes first. */
function servedByOwnServer(): boolean {
  const account = serverAccount.value
  return IS_BROWSER && account !== null && new URL(account.url).origin === window.location.origin
}

/** The web editor starts on a document, except when the address names a page of Home's. */
function startsOnHome({ home, homePage, demo }: LaunchRequest): boolean {
  if (!home || demo || appRuntimeConfig.test) return false
  return isTauri() || appRuntimeConfig.recentFiles || homePage || servedByOwnServer()
}

/** A share link opens its room in a tab of its own, so nothing editable shows before it. */
function openRequestedTab(request: LaunchRequest, joinRoom: (id: string) => boolean): Tab {
  const { design, roomId } = request
  if (design && openDesign(design) && activeTab.value) return activeTab.value
  if (roomId) {
    if (joinRoom(roomId) && activeTab.value) return activeTab.value
    toast.error(collaborationMessages.get().invalidRoomLink)
  }
  return startsOnHome(request) ? createHomeTab() : createTab()
}

async function showDemo({ store }: Tab, demo: { fixture: boolean }): Promise<void> {
  try {
    await openDemoDocument(store, demo)
  } catch (error) {
    console.error('[Demo] Could not open the demo document:', error)
    const reason = error instanceof Error ? error.message : String(error)
    toast.error(notificationMessages.get().openFileFailed({ name: 'Demo', error: reason }))
  }
}

/**
 * Opens the tab the address asks for, unless the app already has tabs, and offers the welcome on
 * a first run. Someone who came for a file or for Settings gets that first: the welcome waits for
 * the next launch. Returns whether it opened a tab.
 */
export function openFirstTab(request: LaunchRequest, joinRoom: (id: string) => boolean): boolean {
  const opensTab = tabCount() === 0
  const tab = activeTab.value ?? openRequestedTab(request, joinRoom)
  if (!opensTab || appRuntimeConfig.test) return opensTab

  if (request.demo) void showDemo(tab, request.demo)
  else if (request.home && !request.settings && !request.cloud) offerWelcomeOnFirstRun()
  return true
}
