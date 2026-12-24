import type { FetchFunction } from '@/app/http/types'

/** The services Kalka gets fonts and their lists from. */
const FONT_HOSTS = new Set([
  'api.fontsource.org',
  'cdn.jsdelivr.net',
  'fonts.google.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com'
])

/** No font comes near this; a larger answer would only fill the memory. */
const MAX_BYTES = 8 * 1024 * 1024

function assertSize(byteLength: number): void {
  if (byteLength > MAX_BYTES) throw new Error('Web font response exceeds the size limit')
}

/** An answer read to its end, within the size allowed, that still tells where it came from. */
async function readWhole(response: Response): Promise<Response> {
  assertSize(Number(response.headers.get('content-length')))
  const bytes = await response.arrayBuffer()
  assertSize(bytes.byteLength)
  const { status, statusText, headers, url } = response
  // A made response has no address of its own, and none can be given to it any other way.
  return Object.defineProperty(new Response(bytes, { status, statusText, headers }), 'url', {
    value: url
  })
}

/** Fetches fonts in a browser: from the font services only, or from the app's own `origin`. */
export function createWebFontFetch(
  fetcher: typeof globalThis.fetch,
  origin: string | null = null
): FetchFunction {
  return async (input, init) => {
    const request = new Request(input, init)
    const from = new URL(request.url)
    if (from.origin === origin) return fetcher(request)
    const isService = from.protocol === 'https:' && FONT_HOSTS.has(from.hostname)
    if (!isService) throw new Error(`Unsupported web font host: ${from.hostname}`)
    return readWhole(await fetcher(request))
  }
}
