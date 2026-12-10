/** Which addresses are the app's own, without Electron imports, for navigation and IPC checks. */

export const APP_SCHEME = 'kalka-app'
export const APP_ORIGIN = `${APP_SCHEME}://app`

/** A page of the app: the built app on `kalka-app://app/`, or the dev server in development. */
export function isAppURL(url: string, devURL: string | undefined): boolean {
  if (devURL) return url === devURL || url.startsWith(`${devURL}/`)
  return url.startsWith(`${APP_ORIGIN}/`)
}

/** The part of Electron's `WebFrameMain` the sender check reads. */
export interface SenderFrame {
  url: string
  parent: unknown
}

/**
 * Whether a native call may run: it comes from the main frame of one of the app's own pages.
 * The preload only reaches main frames, so a call from a subframe, a page that navigated away
 * or a frame already gone is refused.
 */
export function isTrustedSender(
  frame: SenderFrame | null | undefined,
  devURL: string | undefined
): boolean {
  return Boolean(frame && frame.parent === null && isAppURL(frame.url, devURL))
}

/** The name the editor opens its presentation window under (`src/app/prototype/preview-window.ts`). */
export const PREVIEW_WINDOW_NAME = 'kalka-preview'

/**
 * Whether a page asks for the one window the app opens: its presentation window, an empty page
 * the editor draws a prototype into. It loads nothing and, being `about:blank`, is no app page,
 * so it gets no native calls.
 */
export function isPreviewWindowRequest(details: { url: string; frameName: string }): boolean {
  return details.url === 'about:blank' && details.frameName === PREVIEW_WINDOW_NAME
}

/**
 * An address Open from a URL may load in its hidden capture window (`handlers/web-capture.ts`): a
 * web page, never a file on this machine or an address carrying credentials.
 */
export function captureAddress(value: unknown): URL | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    const web = url.protocol === 'https:' || url.protocol === 'http:'
    return web && !url.username && !url.password ? url : null
  } catch {
    return null
  }
}
