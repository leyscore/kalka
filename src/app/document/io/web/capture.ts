import * as v from 'valibot'

import { inlinePageImages, inlineStyleImages } from '@/app/document/io/web/images'
import { isTauri } from '@/app/tauri/env'

// A web page opened from its link, copied as its scripts build it: a browser lays the page out
// at a desktop width, runs it, and copies its body with the styles it computed, as Kalka Snapshot
// copies a page (`extension/src/page/main.ts`). The desktop app does it in a hidden window of its
// own (`electron/src/handlers/web-capture.ts`), the web app through its origin's page capture
// (`vite/page-capture.ts`). Where neither can, the page opens from its server's HTML instead
// (`inlineWebPage`).

/** The web app's page capture, on its own origin. */
const PAGE_CAPTURE_PATH = '/api/capture'

type Fetcher = (input: URL, init?: RequestInit) => Promise<Response>

/** A page as a browser copied it: its HTML, and the address it ended up at. */
export interface CapturedPage {
  html: string
  url: URL
}

const DesktopCapture = v.object({ html: v.string(), url: v.pipe(v.string(), v.url()) })

async function captureInDesktop(url: URL): Promise<CapturedPage> {
  const { invoke } = await import('@tauri-apps/api/core')
  const result = v.parse(
    DesktopCapture,
    await invoke<unknown>('capture_web_page', { url: url.href })
  )
  return { html: result.html, url: new URL(result.url) }
}

async function captureThroughOrigin(url: URL, signal?: AbortSignal): Promise<CapturedPage | null> {
  const endpoint = new URL(PAGE_CAPTURE_PATH, window.location.origin)
  endpoint.searchParams.set('url', url.href)
  const response = await fetch(endpoint, { signal, credentials: 'omit' })
  // A copy of the app served without the capture answers with the app itself, not a page.
  if (!response.ok || response.headers.get('X-Page-Content-Type') !== 'text/html') return null
  return {
    html: await response.text(),
    url: new URL(response.headers.get('X-Page-URL') ?? url.href)
  }
}

/** The page as a browser copied it, or null when no browser could. */
export async function captureWebPage(url: URL, signal?: AbortSignal): Promise<CapturedPage | null> {
  try {
    return isTauri() ? await captureInDesktop(url) : await captureThroughOrigin(url, signal)
  } catch (error) {
    signal?.throwIfAborted()
    console.warn(`The page at ${url.href} could not be captured; opening its HTML instead.`, error)
    return null
  }
}

/**
 * A captured page as the file the DOM import opens: the copy as it is, with the pictures the
 * page could not read itself, which it left as links, read now and written in.
 */
export async function capturedPageDocument(
  { html, url }: CapturedPage,
  fetcher: Fetcher,
  signal?: AbortSignal
): Promise<string> {
  const page = new DOMParser().parseFromString(html, 'text/html')
  await inlinePageImages(page, url, fetcher, signal)
  await inlineStyleImages(page, fetcher, signal)
  // The copy is a fragment, as a paste is: its styles and font links, then its layers.
  return `${page.head.innerHTML}\n${page.body.innerHTML}`
}
