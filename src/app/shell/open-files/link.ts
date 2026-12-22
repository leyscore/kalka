import { setKalkaOpenFileHandler } from '@/app/browser-bridge'
import {
  MAX_REMOTE_DOCUMENT_BYTES,
  readBoundedBody,
  resolveBrowserFileURL
} from '@/app/document/io/web/body'
import { capturedPageDocument, captureWebPage } from '@/app/document/io/web/capture'
import {
  inlineWebPage,
  isWebPageResponse,
  PageReaderError,
  readThroughPageReader,
  webPageFileName
} from '@/app/document/io/web/page'
import { getActiveEditorStoreOrNull } from '@/app/editor/active-store'
import { offerDesignSystem } from '@/app/editor/design-system'
import { rememberImportedSite } from '@/app/project/references'
import { openFileInNewTab } from '@/app/tabs'
import { isTauri } from '@/app/tauri/env'
import { createTauriFetch } from '@/app/tauri/http'
import { IS_BROWSER } from '@/constants'

import { assertReadable } from './formats'
import { explainLinkFailure, RemoteFileStatusError } from './link-errors'

/** How long the desktop app waits for a link to answer in full. */
const DESKTOP_TIMEOUT_MS = 60_000

const desktopFetch = createTauriFetch({
  maxResponseBytes: MAX_REMOTE_DOCUMENT_BYTES,
  timeoutMs: DESKTOP_TIMEOUT_MS
})

/**
 * How a link is read: the desktop app asks its main process, which no site's cross-origin rules
 * stop. A browser reads the link itself, and when the site does not let other sites read it, asks
 * the web app's page reader on its own origin, which reads web pages and their stylesheets.
 */
async function readLink(url: URL, init?: RequestInit): Promise<Response> {
  if (isTauri()) return desktopFetch(url, init)
  try {
    return await fetch(url, init)
  } catch (refusal) {
    if (!(refusal instanceof TypeError) || init?.signal?.aborted) throw refusal
    let page: Response | null = null
    try {
      page = await readThroughPageReader(url, init, window.location.origin)
    } catch (failure) {
      // A reader that is not there says nothing about the link: the first refusal stands.
      if (failure instanceof PageReaderError) throw failure
    }
    if (!page) throw refusal
    return page
  }
}

/** The page as one document: as its scripts draw it, or the server's HTML where that is all. */
async function importPage(html: Uint8Array, url: URL, signal: AbortSignal): Promise<string> {
  const captured = await captureWebPage(url, signal)
  if (captured) return capturedPageDocument(captured, readLink, signal)
  return inlineWebPage(new TextDecoder().decode(html), url, readLink, signal)
}

/** A site opened from its link is where a design system most often starts. */
function welcomeSite(url: URL, fileName: string): void {
  const store = getActiveEditorStoreOrNull()
  if (!store) return
  rememberImportedSite(store, url)
  offerDesignSystem(store, fileName.replace(/\.html$/, ''))
}

/**
 * Fetches a document over HTTP and opens it in a new tab: a `.fig`, `.pen` or `.html` file, or a
 * web page, which imports as layers with the stylesheets it links (`@/app/document/io/web/page`).
 */
export async function openBrowserFileFromURL(url: URL, init?: RequestInit): Promise<void> {
  // A reply over the size cap is given up here; the caller's own signal still cancels the rest.
  const oversize = new AbortController()
  const signals = [oversize.signal, init?.signal].filter((signal) => !!signal)
  const signal = AbortSignal.any(signals)

  const response = await readLink(url, { ...init, signal }).catch((error: unknown) => {
    throw explainLinkFailure(url, error)
  })
  if (!response.ok) throw new RemoteFileStatusError(response)
  const bytes = await readBoundedBody(response, MAX_REMOTE_DOCUMENT_BYTES, {
    onExceeded: () => oversize.abort()
  })
  if (bytes.byteLength === 0) {
    throw new Error('Failed to fetch file: the response carried no body')
  }

  const linkName = decodeURIComponent(url.pathname.split('/').pop() ?? '')
  // On the desktop the link is no path to save to, so the tab keeps none.
  const sourcePath = isTauri() ? undefined : url.href
  // A redirect may have moved the page: its own addresses are relative to where it ended up.
  const finalURL = response.url ? new URL(response.url) : url

  if (!isWebPageResponse(finalURL, response.headers.get('content-type'), linkName)) {
    assertReadable(linkName)
    const file = new File([bytes], linkName, { type: 'application/octet-stream' })
    await openFileInNewTab(file, undefined, sourcePath)
    return
  }
  const pageName = webPageFileName(finalURL)
  const page = await importPage(bytes, finalURL, signal)
  await openFileInNewTab(new File([page], pageName, { type: 'text/html' }), undefined, sourcePath)
  welcomeSite(finalURL, pageName)
}

if (IS_BROWSER && 'window' in globalThis) {
  setKalkaOpenFileHandler((path: string) => openBrowserFileFromURL(resolveBrowserFileURL(path)))
}
