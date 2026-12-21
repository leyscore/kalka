import { omit } from 'es-toolkit'
import type { RouteLocationNormalizedLoaded, Router } from 'vue-router'

import { collaborationMessages } from '@kalka/vue'

import { bindDesktopRoomLinks } from '@/app/collab/room/links'
import { joinKalkaCloud } from '@/app/collab/server/cloud'
import { openServerDocument, shareToServer } from '@/app/collab/server/documents'
import { launchFromServerLink, type ServerLaunchActions } from '@/app/collab/server/launch'
import {
  bindDesktopServerLinks,
  offerLinkedServer,
  takeWebServerLink
} from '@/app/collab/server/links'
import { openWebLinkFromLocation, withoutWebLinkParams } from '@/app/document/io/web/link'
import { homeFilesTab } from '@/app/home/files-tab'
import { fillNewDocument } from '@/app/home/start'
import { useSubscriptions } from '@/app/runtime/listen'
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
import { isTauri } from '@/app/tauri/env'
import { IS_BROWSER } from '@/constants'

import { confirmAccountSwitch } from './account-switch'
import { selectLinkedLayer } from './files'

interface LaunchLinks {
  router: Router
  route: RouteLocationNormalizedLoaded
  joinRoom: (id: string) => boolean
  /** The tab on screen is the blank one the app opened for this launch. */
  startedBlank: boolean
  /** The app was opened with a launch link of Kalka Cloud's. */
  fromCloud: boolean
}

function offerServer(address: string): void {
  offerLinkedServer(address, () => openSettings('server'))
}

/** What a launch link of Kalka Cloud's does with the file it names. */
function cloudActions({ startedBlank }: LaunchLinks): ServerLaunchActions {
  return {
    openDocument: (document) => void openServerDocument(document),
    confirmSwitch: confirmAccountSwitch,
    async createDocument(start) {
      // The blank tab the editor opened with takes the new file; otherwise a tab of its own.
      if (!startedBlank) createTab()
      else if (activeTab.value?.kind === 'home') createDocumentInCurrentTab()
      const store = getActiveStore()
      await shareToServer(store)
      await fillNewDocument(store, start)
    },
    started: () => toast.startProgress(collaborationMessages.get().serverLaunchOpening).dismiss,
    failed(failure, serverURL) {
      const messages = collaborationMessages.get()
      const reason =
        failure === 'missing' ? messages.serverLaunchFileGone : messages.serverLaunchFailed
      toast.error(reason, {
        label: messages.serverBackToWorkspace,
        run: () => window.location.assign(serverURL)
      })
    }
  }
}

/** Served by Kalka Cloud, the app signs in to the person's workspace and shows its files on Home. */
async function showCloudFiles({ startedBlank }: LaunchLinks): Promise<void> {
  const cloud = await joinKalkaCloud(window.location.origin)
  if (cloud.kind !== 'joined') return
  homeFilesTab.value = 'server'
  // The first visit opened on a blank file before the Cloud answered: Home replaces it.
  const tab = activeTab.value
  if (!startedBlank || tabCount() !== 1 || tab?.kind !== 'document') return
  if (tab.store.hasUnsavedChanges()) return
  createHomeTab()
  await closeTab(tab.id, 'discard')
}

/**
 * Takes the links off the browser's address bar. What each one carried is dropped through the
 * router rather than `history`: the router keeps its own copy of the address and puts it back on
 * the next navigation. The rest of the address stays, so a link works on any page.
 */
async function openWebLinks(links: LaunchLinks): Promise<void> {
  const { router, route, fromCloud } = links
  const { location } = window

  const server = takeWebServerLink()
  if (server) {
    await router.replace({ query: omit(route.query, ['kalka-server']) })
    offerServer(server)
  }

  try {
    const dropLaunch = () => void router.replace({ path: route.path, query: route.query, hash: '' })
    await launchFromServerLink(location.hash, location.origin, dropLaunch, cloudActions(links))
    if (!fromCloud) await showCloudFiles(links)

    const dropFile = () => {
      const { path, query, hash } = route
      void router.replace({ path, query: withoutWebLinkParams(query), hash })
    }
    await openWebLinkFromLocation(location.search, dropFile, {
      selectByName: selectLinkedLayer,
      notify: (message, level) => void toast[level](message)
    })
  } catch (error) {
    console.error('[Web link]', error)
  }
}

/**
 * Follows the links the app is opened with, and on the desktop those that come while it runs: a
 * shared room, a server to connect to, a Kalka Cloud file, or a document on the web. Returns what
 * starts it.
 */
export function useLaunchLinks(links: LaunchLinks): () => Promise<void> {
  const keep = useSubscriptions()

  function joinLinkedRoom(id: string) {
    if (!links.joinRoom(id)) toast.error(collaborationMessages.get().invalidRoomLink)
  }

  return async () => {
    if (IS_BROWSER && !isTauri()) return openWebLinks(links)
    try {
      await keep(() => bindDesktopRoomLinks(joinLinkedRoom))
    } catch (error) {
      console.error('[Room link]', error)
    }
    try {
      await keep(() => bindDesktopServerLinks(offerServer))
    } catch (error) {
      console.error('[Server link]', error)
    }
  }
}
