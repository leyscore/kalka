import type { LocationQuery, RouteLocationNormalizedLoaded } from 'vue-router'

import { normalizeServerURL } from '@/app/collab/server/api'
import { filesListFromPath } from '@/app/home/files-route'
import { isWelcomePath } from '@/app/onboarding/route'
import { settingsSectionFromPath } from '@/app/settings/route'
import { teamPageFromPath } from '@/app/team/route'
import { IS_BROWSER } from '@/constants'

/** A document on a server, as its address names it. */
export interface DesignLink {
  id: string
  slug: string
  /** The layer to show once the document arrives. */
  node: string | null
  /** The server a link names, so someone not signed in knows where to sign in. */
  server: string | null
}

/** What the address the app was opened with asks for. */
export interface LaunchRequest {
  design: DesignLink | null
  roomId: string | null
  demo: { fixture: boolean } | null
  /** One of Home's lists or of the team's pages. */
  homePage: boolean
  /** Home, or a page that opens over it: Settings and the welcome. */
  home: boolean
  /** Settings, typed or from a server link. */
  settings: boolean
  /** Kalka Cloud's launch link, to work on one of its files. */
  cloud: boolean
}

/** A parameter that may repeat in the address counts only when it stands alone. */
function single(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

/** The server a document's link names. */
export function linkedServer({ server }: LocationQuery): string | null {
  return typeof server === 'string' ? normalizeServerURL(server) : null
}

export function readLaunchRequest(route: RouteLocationNormalizedLoaded): LaunchRequest {
  const { path, params, query, meta } = route
  const id = single(params.id)
  const homePage = filesListFromPath(path) !== null || teamPageFromPath(path) !== null
  const settingsPage = settingsSectionFromPath(path) !== null
  const { hash, search } = IS_BROWSER ? window.location : { hash: '', search: '' }
  return {
    design: id
      ? {
          id,
          slug: single(params.slug) ?? '',
          node: single(query['node-id']),
          server: linkedServer(query)
        }
      : null,
    roomId: single(params.roomId),
    demo: meta.demo ? { fixture: 'fixture' in query } : null,
    homePage,
    home: path === '/' || homePage || settingsPage || isWelcomePath(path),
    settings: settingsPage || new URLSearchParams(search).has('kalka-server'),
    cloud: hash.includes('kalka-server=')
  }
}
