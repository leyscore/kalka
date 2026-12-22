import { omit } from 'es-toolkit'
import type { RouteLocationNormalizedLoaded, Router } from 'vue-router'

import { collaborationMessages } from '@kalka/vue'

import { joinKalkaCloud } from '@/app/collab/server/cloud'
import { openServerDocument, shareToServer } from '@/app/collab/server/documents'
import {
  launchFromServerLink,
  type ServerLaunchActions,
  type ServerLaunchFailure,
  type ServerLaunchStart
} from '@/app/collab/server/launch'
import { offerLinkedServer, takeWebServerLink } from '@/app/collab/server/links'
import { openWebLinkFromLocation, withoutWebLinkParams } from '@/app/document/io/web/link'
import { homeFilesTab } from '@/app/home/files-tab'
import { fillNewDocument } from '@/app/home/start'
import { openSettings } from '@/app/settings/open'
import { toast } from '@/app/shell/ui'
import {
  activeTab,
  closeTab,
  createDocumentInCurrentTab,
  createHomeTab,
  createTab,
  getActiveStore,
  tabCount
} from '@/app/tabs'

import { askAccountSwitch } from './account-switch'
import type { WindowStart } from './first-tab'
import { showNamedLayer } from './named-layer'

/** Fills in Settings › Server with the address a link names; signing in stays the person's step. */
export function offerServer(url: string): void {
  offerLinkedServer(url, () => openSettings('server'))
}

/** Starts the new file a launch link asks for, in the blank tab the window opened with if any. */
async function createLaunchedDocument(
  request: ServerLaunchStart,
  { empty }: WindowStart
): Promise<void> {
  if (!empty) createTab()
  else if (activeTab.value?.kind === 'home') createDocumentInCurrentTab()
  const store = getActiveStore()
  await shareToServer(store)
  await fillNewDocument(store, request)
}

function reportLaunchFailure(failure: ServerLaunchFailure, serverURL: string): void {
  const messages = collaborationMessages.get()
  toast.error(failure === 'missing' ? messages.serverLaunchFileGone : messages.serverLaunchFailed, {
    label: messages.serverBackToWorkspace,
    run: () => window.location.assign(serverURL)
  })
}

function launchActions(start: WindowStart): ServerLaunchActions {
  return {
    openDocument: (document) => void openServerDocument(document),
    createDocument: (request) => createLaunchedDocument(request, start),
    confirmSwitch: askAccountSwitch,
    started: () => {
      const progress = toast.startProgress(collaborationMessages.get().serverLaunchOpening)
      return () => progress.dismiss()
    },
    failed: reportLaunchFailure
  }
}

/** The blank file a first visit opened on before the Cloud answered, still as it was. */
function untouchedFirstFile({ empty }: WindowStart): string | null {
  const tab = activeTab.value
  if (!empty || tabCount() !== 1 || tab?.kind !== 'document') return null
  return tab.store.hasUnsavedChanges() ? null : tab.id
}

/** Where Kalka Cloud serves the app, signs in to the person's workspace and shows its files. */
async function showCloudWorkspace(start: WindowStart): Promise<void> {
  const { kind } = await joinKalkaCloud(window.location.origin)
  if (kind !== 'joined') return
  homeFilesTab.value = 'server'
  const blank = untouchedFirstFile(start)
  if (!blank) return
  createHomeTab()
  await closeTab(blank, 'discard')
}

/**
 * Follows the links a browser reads off its address bar: a server to connect to, a file to work
 * on from Kalka Cloud, then a file on the web. The desktop app receives its links from the system.
 *
 * What a link asked for leaves the address through the router, never through `history` alone: the
 * router keeps its own copy of the address and would write it back on the next navigation.
 */
export async function followWebLinks(router: Router, start: WindowStart): Promise<void> {
  const address = () => router.currentRoute.value
  const rewrite = (change: Partial<Pick<RouteLocationNormalizedLoaded, 'query' | 'hash'>>) => {
    const { path, query, hash } = address()
    return router.replace({ path, query, hash, ...change })
  }

  const server = takeWebServerLink()
  if (server) {
    await rewrite({ query: omit(address().query, ['kalka-server']) })
    offerServer(server)
  }
  try {
    const { hash, origin } = window.location
    await launchFromServerLink(hash, origin, () => void rewrite({ hash: '' }), launchActions(start))
    if (!start.fromCloud) await showCloudWorkspace(start)
    const dropFile = () => void rewrite({ query: withoutWebLinkParams(address().query) })
    await openWebLinkFromLocation(window.location.search, dropFile, {
      selectByName: showNamedLayer,
      notify: (message, level) => (level === 'error' ? toast.error : toast.info)(message)
    })
  } catch (error) {
    console.error('[Web link]', error)
  }
}
