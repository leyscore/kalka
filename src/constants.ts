import { IS_BROWSER, IS_TAURI } from '@kalka/core/constants'
import type { Color } from '@kalka/scene-graph/primitives'

export { IS_BROWSER, IS_TAURI }

/**
 * The collaboration namespace. It names the shared document format and how peers send it, so
 * builds that sync the layer tree or variables differently, or encode what they send
 * differently, never join each other's rooms; change it with either.
 */
export const COLLAB_APP_ID = 'kalka/5'

/**
 * The most a room message may decode to, compressed or not. A peer's update past it is dropped
 * before it is decoded, so a small compressed reply cannot expand without bound.
 */
export const MAX_COLLAB_MESSAGE_BYTES = 256 * 1024 * 1024

/**
 * What a room's ID is drawn from. Knowing the ID is all it takes to join, and the topics that
 * peers meet on are public, so an ID has to be too long to guess: these give it about 165 bits.
 */
export const ROOM_ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789'
export const ROOM_ID_LENGTH = 32

/** How long a room tab tries to reach the service that introduces peers before saying it cannot. */
export const ROOM_UNREACHABLE_MS = 20_000
/** How often a room tab rechecks its connection while it waits for the file. */
export const ROOM_STATUS_TICK_MS = 500

export const WEB_APP_ORIGIN = 'https://kalka.design'
const REPOSITORY = 'https://github.com/leyscore/kalka'
/** Where the desktop app's installers are published. */
export const DESKTOP_DOWNLOAD_URL = `${REPOSITORY}/releases/latest`
/** A desktop version's page, with its notes in full. */
export const releaseNotesURL = (version: string) => `${REPOSITORY}/releases/tag/v${version}`
/** What a Kalka server is and how to run one. */
export const SERVER_GUIDE_URL = `${REPOSITORY}/tree/main/server#readme`
export const NODE_DOWNLOAD_URL = 'https://nodejs.org/en/download'

/** The site's language folder for each app language; English is the site's root. */
const DOCS_LANGUAGES: Record<string, string> = {
  de: 'de',
  es: 'es',
  fr: 'fr',
  it: 'it',
  ja: 'ja',
  pl: 'pl',
  ru: 'ru',
  'zh-CN': 'zh'
}

/** The user documentation on kalka.design, in the app's language when the site has it. */
export function docsURL(locale: string): string {
  const language = DOCS_LANGUAGES[locale]
  return `${WEB_APP_ORIGIN}${language ? `/${language}` : ''}/docs`
}

/** The link that opens a room. The desktop app has no address of its own, so it gives the site's. */
export function getShareURL(roomId: string): string {
  const inBrowser = IS_BROWSER && !IS_TAURI
  return new URL(`/share/${roomId}`, inBrowser ? location.origin : WEB_APP_ORIGIN).href
}

const opaque = (r: number, g: number, b: number): Color => ({ r, g, b, a: 1 })

/** The colors people in a room are told apart by, taken in turn. A saved choice is an index. */
export const PEER_COLORS: Color[] = [
  opaque(0.96, 0.26, 0.21), // red
  opaque(0.13, 0.59, 0.95), // blue
  opaque(0.3, 0.69, 0.31), // green
  opaque(1, 0.76, 0.03), // amber
  opaque(0.61, 0.15, 0.69), // purple
  opaque(1, 0.34, 0.13), // orange
  opaque(0, 0.74, 0.83), // cyan
  opaque(0.91, 0.12, 0.39) // pink
]

export const ASSET_GRID_THUMBNAIL_SIZE = 96
export const ASSET_LIST_THUMBNAIL_SIZE = 40
export const ASSET_THUMBNAIL_RENDER_SCALE = 2

export const ACTION_TOAST_DURATION = 800

export const ACP_PERMISSION_TIMEOUT_MS = 60_000

/**
 * Adding breakpoints by hand is held back until a new one reflows its content to its width;
 * breakpoints an agent or an import made still show on the canvas as artboards.
 */
export const BREAKPOINTS_UI = false
