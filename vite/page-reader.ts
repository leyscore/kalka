// The page reader: `/api/page?url=…` on the web app's own origin reads a web page, a stylesheet or a
// picture for Open from a URL, when the site does not let other sites read it. The desktop app reads
// pages through its main process and never calls it. The demo site's Worker serves it
// (`vite/page-reader-worker.ts`), and so does the development server (`pageReaderPlugin`).
//
// It is not a general proxy: only GET from the app's own pages (never a navigation), only
// http(s) addresses on the public internet, only HTML, CSS and images, at most 8 MB, no cookies either
// way, and the reply is always served as plain text in a sandbox, so a page read through it can
// never run as the app's origin.

import type { Plugin } from 'vite'

export const PAGE_READER_PATH = '/api/page'

/** The largest page or stylesheet the reader passes on. */
const MAX_PAGE_BYTES = 8 * 1024 * 1024
/** How long the site may take to answer in full. */
const READ_TIMEOUT_MS = 20_000
/** Types the reader passes on: pages, their stylesheets and their pictures, nothing a page could not show. */
const READABLE_TYPE =
  /^\s*(text\/html|application\/xhtml\+xml|text\/css|image\/(png|jpeg|gif|webp|avif|svg\+xml))\b/i

/** Why the reader did not pass a page on, for the app to put in words. */
export type PageReaderError =
  | 'refused'
  | 'invalid-url'
  | 'unreachable'
  | 'not-a-page'
  | 'too-large'
  | 'busy'

export const SAFE_HEADERS = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "sandbox; default-src 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer'
}

export function failure(status: number, error: PageReaderError): Response {
  return new Response(error, {
    status,
    headers: { ...SAFE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'X-Page-Error': error }
  })
}

/** Private, loopback, link-local, shared and multicast IPv4 ranges, as first octet and second-octet span. */
const PRIVATE_V4: readonly [number, number, number][] = [
  [0, 0, 255],
  [10, 0, 255],
  [127, 0, 255],
  [100, 64, 127],
  [169, 254, 254],
  [172, 16, 31],
  [192, 168, 168]
]

function isPrivateV4(a: number, b: number): boolean {
  return a >= 224 || PRIVATE_V4.some(([first, low, high]) => a === first && b >= low && b <= high)
}

/** Loopback, unique local, link-local and IPv4-mapped IPv6 addresses. */
const PRIVATE_V6 = /^(::1?$|f[cd]|fe80|::ffff:)/

/** Whether a host is this machine or a private network, which the reader never reaches. */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (/(^|\.)(localhost|local|internal|lan|home\.arpa)$/.test(host)) return true
  if (host.includes(':')) return PRIVATE_V6.test(host)
  // A bare name such as `intranet` resolves only on a private network.
  if (!host.includes('.')) return true
  const v4 = host.match(/^(\d+)\.(\d+)\.\d+\.\d+$/)
  return v4 ? isPrivateV4(Number(v4[1]), Number(v4[2])) : false
}

/** An address the reader may read: http(s) on the public internet, with no credentials. */
export function readableAddress(raw: string, base?: URL): URL | null {
  let target: URL
  try {
    target = new URL(raw, base)
  } catch {
    return null
  }
  if (target.protocol !== 'https:' && target.protocol !== 'http:') return null
  if (target.username || target.password || isPrivateHost(target.hostname)) return null
  target.hash = ''
  return target
}

/** How many redirects the reader follows, each held to the same rules as the first address. */
const MAX_REDIRECTS = 5

async function fetchFollowing(target: URL, fetcher: typeof fetch): Promise<Response | null> {
  const signal = AbortSignal.timeout(READ_TIMEOUT_MS)
  let address = target
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await fetcher(address.href, {
      headers: {
        Accept:
          'text/html,application/xhtml+xml,text/css;q=0.9,image/webp,image/png,image/jpeg,image/svg+xml;q=0.8,*/*;q=0.1'
      },
      redirect: 'manual',
      signal
    })
    const location = response.headers.get('location')
    if (response.status < 300 || response.status >= 400 || !location) {
      // `Response.url` is read-only and empty on a manual fetch: the reply carries where it came from.
      return Object.defineProperty(response, 'url', { value: address.href })
    }
    await response.body?.cancel()
    const next = readableAddress(location, address)
    if (!next) return null
    address = next
  }
  return null
}

/**
 * Whether the request comes from one of the app's own pages as a script's fetch: a browser
 * marks a navigation, or a fetch from another site, so neither is served.
 */
export function fromTheApp(request: Request): boolean {
  const site = request.headers.get('Sec-Fetch-Site')
  const mode = request.headers.get('Sec-Fetch-Mode')
  return site === 'same-origin' && (mode === 'cors' || mode === 'same-origin')
}

async function readBody(response: Response): Promise<Uint8Array<ArrayBuffer> | null> {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > MAX_PAGE_BYTES) return null
  const stream = response.body
  if (!stream) return new Uint8Array()
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_PAGE_BYTES) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const body = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  return body
}

/** Answers one `/api/page` request; `fetcher` reads the site. */
export async function readPage(request: Request, fetcher: typeof fetch = fetch): Promise<Response> {
  if (request.method !== 'GET') return failure(405, 'refused')
  if (!fromTheApp(request)) return failure(403, 'refused')
  const target = readableAddress(new URL(request.url).searchParams.get('url') ?? '')
  if (!target) return failure(400, 'invalid-url')

  let upstream: Response | null
  try {
    upstream = await fetchFollowing(target, fetcher)
  } catch {
    return failure(502, 'unreachable')
  }
  if (!upstream) return failure(400, 'invalid-url')
  const finalURL = upstream.url
  const type = upstream.headers.get('content-type') ?? ''
  if (upstream.ok && !READABLE_TYPE.test(type)) {
    await upstream.body?.cancel()
    return failure(415, 'not-a-page')
  }
  const body = await readBody(upstream).catch(() => null)
  if (!body) return failure(413, 'too-large')
  return new Response(body, {
    // The site's own status, so a missing page still reads as missing.
    status: upstream.status,
    headers: {
      ...SAFE_HEADERS,
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Page-Content-Type': type,
      'X-Page-URL': finalURL
    }
  })
}

export function headersOf(raw: Record<string, string | string[] | undefined>): Headers {
  const headers = new Headers()
  for (const [name, value] of Object.entries(raw)) {
    if (typeof value === 'string') headers.set(name, value)
  }
  return headers
}

/** Serves the page reader from the development server, as the demo site's Worker does. */
export function pageReaderPlugin(): Plugin {
  return {
    name: 'kalka-page-reader',
    configureServer(server) {
      server.middlewares.use(PAGE_READER_PATH, (incoming, outgoing) => {
        const url = new URL(incoming.originalUrl ?? incoming.url ?? '/', 'http://localhost')
        const request = new Request(url, {
          method: incoming.method,
          headers: headersOf(incoming.headers)
        })
        void readPage(request).then(async (response) => {
          outgoing.statusCode = response.status
          for (const [name, value] of response.headers) outgoing.setHeader(name, value)
          outgoing.end(Buffer.from(await response.arrayBuffer()))
          return undefined
        })
      })
    }
  }
}
