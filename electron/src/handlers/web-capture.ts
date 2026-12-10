import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { app, BrowserWindow, session, type Session, type WebContents } from 'electron'

import { drivePageCapture, type PageCaptureResult } from '../../../extension/src/page/protocol'
import { captureAddress } from '../origin'

// Open from a URL copies a web page as its scripts build it, the way Kalka Snapshot copies one: the
// page loads in a window that is never shown, at a desktop width, in a session of its own that
// shares nothing with the app (no cookies, no storage, no permissions, no downloads), and the page
// capture built from `extension/src/page/main.ts` copies its body. The page reaches the app only
// as the HTML this returns; it has no preload and its frames are never trusted senders.

/** The desktop width pages are laid out at, as the web app's capture lays them out. */
const VIEWPORT = { width: 1440, height: 900 }
const PARTITION = 'kalka-web-capture'
/** How long the page may take to load, then to be copied. */
const LOAD_TIMEOUT_MS = 25_000
const CAPTURE_TIMEOUT_MS = 40_000
/** Chromium's code for a load replaced by another, such as a page that redirects itself. */
const ABORTED = /ERR_ABORTED|\(-3\)/

const here = dirname(fileURLToPath(import.meta.url))

let captureSession: Session | null = null
let script: Promise<string> | null = null

/** The page capture script, built beside the main process by `bun run --cwd electron build`. */
function pageCaptureScript(): Promise<string> {
  script ??= readFile(join(here, 'page-capture.js'), 'utf8').catch((error: unknown) => {
    script = null
    throw error
  })
  return script
}

/** The session captures run in: in memory only, and allowed nothing a page may ask for. */
function webCaptureSession(): Session {
  if (captureSession) return captureSession
  const own = session.fromPartition(PARTITION)
  own.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  own.setPermissionCheckHandler(() => false)
  own.on('will-download', (event) => event.preventDefault())
  captureSession = own
  return own
}

/** Whether web contents belong to a capture, which `lockDown` keeps apart from the app's own. */
export function isWebCaptureContents(contents: WebContents): boolean {
  return captureSession !== null && contents.session === captureSession
}

/**
 * Keeps a page being captured in its window: it may move between web pages, as a site that
 * redirects itself does, but opens no window and nothing outside.
 */
export function lockDownWebCapture(contents: WebContents): void {
  contents.on('will-navigate', (event, url) => {
    if (!/^https?:\/\//.test(url)) event.preventDefault()
  })
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
}

function captureWindow(): BrowserWindow {
  return new BrowserWindow({
    show: false,
    width: VIEWPORT.width,
    height: VIEWPORT.height,
    useContentSize: true,
    webPreferences: {
      offscreen: true,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      session: webCaptureSession(),
      spellcheck: false,
      backgroundThrottling: false
    }
  })
}

async function withTimeout<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      work,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms)
      })
    ])
  } finally {
    clearTimeout(timer)
  }
}

/** Opens a web page in a hidden window and copies it as Kalka Snapshot copies a page. */
export async function captureWebPage(address: unknown): Promise<PageCaptureResult> {
  const url = captureAddress(address)
  if (!url) throw new Error('Only a web page can be captured.')
  const code = await pageCaptureScript()
  const window = captureWindow()
  const contents = window.webContents
  try {
    window.setContentSize(VIEWPORT.width, VIEWPORT.height)
    await withTimeout(
      // A site serves the page it serves Chrome, not one for an app it does not know. Set for
      // the page alone: a session-wide one turns some sites' replies into failed loads.
      contents
        .loadURL(url.href, {
          userAgent: app.userAgentFallback.replace(/ (?:Kalka|Electron)\/\S+/g, '')
        })
        .catch((error: unknown) => {
        // A page that moved itself on loaded the page it moved to.
        if (!ABORTED.test(String(error))) throw error
      }),
      LOAD_TIMEOUT_MS,
      'The page took too long to load.'
    )
    if (!captureAddress(contents.getURL())) throw new Error('The page left the web.')
    return await drivePageCapture(
      {
        evaluate: (expression) => contents.executeJavaScript(expression),
        shoot: async () => (await contents.capturePage()).toDataURL()
      },
      { script: code, timeoutMs: CAPTURE_TIMEOUT_MS }
    )
  } finally {
    window.destroy()
  }
}
