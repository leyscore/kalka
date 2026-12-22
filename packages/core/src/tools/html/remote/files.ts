import { computeImageHash, imageExtension, videoType } from '@kalka/scene-graph/images'

import { fontFileFormat } from '#core/text/project-fonts'
import type { WebFontFetch } from '#core/text/web-font/provider-fetch'

/**
 * Files of other sites, read once when a page that names them is written into a design, and kept
 * with the document from then on. They are asked for without cookies and without saying where from;
 * nothing that runs is among them.
 */

export type RemoteKind = 'sheet' | 'font' | 'image' | 'video'

export interface RemoteFile {
  bytes: Uint8Array
  /** Where it came from in the end, which the addresses in a style sheet are relative to. */
  address: URL
}

const MIB = 1024 * 1024
const MAX_BYTES: Readonly<Record<RemoteKind, number>> = {
  sheet: 4 * MIB,
  font: 8 * MIB,
  image: 16 * MIB,
  video: 48 * MIB
}

/** A page that names more than this many files keeps the rest as addresses. */
const MAX_FILES = 200

/** How long a site may take to answer: whoever writes the page waits for it. */
const PATIENCE_MS = 12_000

const ACCEPTED: Readonly<Record<RemoteKind, (file: RemoteFile) => boolean>> = {
  // A page that says the sheet is gone is no style sheet.
  sheet: ({ bytes }) =>
    !new TextDecoder().decode(bytes.subarray(0, 256)).trimStart().startsWith('<'),
  font: ({ bytes }) => fontFileFormat(bytes) !== null,
  image: ({ bytes }) => imageExtension(bytes) !== 'bin',
  video: ({ bytes }) => videoType(bytes) !== null
}

/** This machine and private networks, where nothing a page shows is to be asked for. */
function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  if (host.startsWith('[') || !host.includes('.')) return true
  if (/\.(?:localhost|local|internal|lan|home\.arpa)\.?$/.test(host)) return true
  const address = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(host)
  if (!address) return false
  const [a, b] = address.slice(1).map(Number)
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  )
}

/** An address on another site, from one written in a page or in the sheet at `base`. */
export function remoteAddress(written: string, base?: URL): URL | null {
  const text = written.trim().replace(/^\/\//, 'https://')
  if (!base && !/^https:/i.test(text)) return null
  if (!URL.canParse(text, base)) return null
  const url = new URL(text, base)
  if (url.protocol !== 'https:' || url.username || url.password) return null
  return isPrivateHost(url.hostname) ? null : url
}

let fetcher: WebFontFetch | null = null

/** Sets how files of other sites are read; none are until the host does. */
export function setRemoteFileFetch(fetch: WebFontFetch | null): void {
  fetcher = fetch
}

export function readsRemoteFiles(): boolean {
  return fetcher !== null
}

async function read(url: URL, kind: RemoteKind): Promise<RemoteFile | null> {
  if (!fetcher) return null
  try {
    const response = await fetcher(url.href, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(PATIENCE_MS)
    })
    if (!response.ok || Number(response.headers.get('content-length')) > MAX_BYTES[kind])
      return null
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES[kind]) return null
    // A site can send on to an address that is not to be asked for.
    const address = response.url ? remoteAddress(response.url) : url
    if (!address) return null
    const file = { bytes, address }
    return ACCEPTED[kind](file) ? file : null
  } catch {
    // A site that does not answer leaves the page without that file, never unwritten.
    return null
  }
}

/** Reads each file once, however often a page names it. */
export class RemoteReader {
  private readonly files = new Map<string, Promise<RemoteFile | null>>()

  read(url: URL, kind: RemoteKind): Promise<RemoteFile | null> {
    const key = `${kind} ${url.href}`
    let file = this.files.get(key)
    if (!file) {
      if (this.files.size >= MAX_FILES) return Promise.resolve(null)
      file = read(url, kind)
      this.files.set(key, file)
    }
    return file
  }
}

/** Keeps a picture or a clip with the document, and gives the name a page has for it. */
export function keepMedia(images: Map<string, Uint8Array>, bytes: Uint8Array): string {
  const hash = computeImageHash(bytes)
  if (!images.has(hash)) images.set(hash, bytes)
  return `kalka-image:${hash}`
}
