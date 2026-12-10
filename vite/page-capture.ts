// The page capture: `/api/capture?url=…` on the web app's own origin opens a web page in a headless
// browser at a desktop width, lets its scripts build it, and copies it as Kalka Snapshot does
// (`extension/src/page/main.ts`), for Open from a URL. The demo site's Worker serves it with
// Cloudflare's Browser Run (`vite/page-reader-worker.ts`), the development server with Playwright's
// Chromium (`vite/page-capture-dev.ts`). The app falls back on the page reader when it fails.
//
// It follows the page reader's rules (`vite/page-reader.ts`): only GET from the app's own pages,
// only http(s) addresses on the public internet, no cookies, one page per request, and the reply,
// at most 32 MB, is always served as plain text in a sandbox.

import { fromUint8Array } from 'js-base64'

import { drivePageCapture } from '../extension/src/page/protocol'
import { failure, fromTheApp, readableAddress, SAFE_HEADERS } from './page-reader'

export const PAGE_CAPTURE_PATH = '/api/capture'

/** The desktop width pages are laid out at, as Open from a URL lays them out. */
export const CAPTURE_VIEWPORT = { width: 1440, height: 900 }
/** How long the page may take to load, then to be copied. */
const LOAD_TIMEOUT_MS = 25_000
const CAPTURE_TIMEOUT_MS = 40_000
/** The largest copy passed on: its pictures and fonts are written in. */
const MAX_CAPTURE_BYTES = 32 * 1024 * 1024

/** What the capture needs of a browser tab: the subset Playwright's `Page` has everywhere. */
export interface CaptureTab {
  setViewportSize: (size: { width: number; height: number }) => Promise<void>
  goto: (url: string, options: { timeout: number; waitUntil: 'load' }) => Promise<unknown>
  url: () => string
  evaluate: (expression: string) => Promise<unknown>
  screenshot: (options: { type: 'png' }) => Promise<Uint8Array>
}

/** A browser opened for one capture, closed after it whatever happens. */
export interface CaptureBrowser {
  newTab: () => Promise<CaptureTab>
  close: () => Promise<void>
}

/** Thrown by `open` when the browser service is out of browsers or of time for the day. */
export class CaptureBusyError extends Error {
  constructor(cause?: unknown) {
    super('No browser is free to capture the page.', { cause })
    this.name = 'CaptureBusyError'
  }
}

function pngDataURL(bytes: Uint8Array): string {
  return `data:image/png;base64,${fromUint8Array(bytes)}`
}

/** Opens the page in `tab` and copies it; the address it ended up at must be readable too. */
export async function captureInTab(tab: CaptureTab, target: URL, script: string) {
  await tab.setViewportSize(CAPTURE_VIEWPORT)
  await tab.goto(target.href, { timeout: LOAD_TIMEOUT_MS, waitUntil: 'load' })
  if (!readableAddress(tab.url())) return null
  return drivePageCapture(
    {
      evaluate: (expression) => tab.evaluate(expression),
      shoot: async () => pngDataURL(await tab.screenshot({ type: 'png' }))
    },
    { script, timeoutMs: CAPTURE_TIMEOUT_MS }
  )
}

/** Answers one `/api/capture` request; `open` starts a browser, `script` is the page capture. */
export async function capturePage(
  request: Request,
  open: () => Promise<CaptureBrowser>,
  script: () => Promise<string>
): Promise<Response> {
  if (request.method !== 'GET') return failure(405, 'refused')
  if (!fromTheApp(request)) return failure(403, 'refused')
  const target = readableAddress(new URL(request.url).searchParams.get('url') ?? '')
  if (!target) return failure(400, 'invalid-url')

  let browser: CaptureBrowser
  try {
    browser = await open()
  } catch (error) {
    return error instanceof CaptureBusyError ? failure(429, 'busy') : failure(503, 'unreachable')
  }
  try {
    const result = await captureInTab(await browser.newTab(), target, await script())
    if (!result) return failure(400, 'invalid-url')
    const body = new TextEncoder().encode(result.html)
    if (body.byteLength > MAX_CAPTURE_BYTES) return failure(413, 'too-large')
    return new Response(body, {
      status: 200,
      headers: {
        ...SAFE_HEADERS,
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Page-Content-Type': 'text/html',
        'X-Page-URL': result.url
      }
    })
  } catch {
    return failure(502, 'unreachable')
  } finally {
    await browser.close().catch(() => undefined)
  }
}
