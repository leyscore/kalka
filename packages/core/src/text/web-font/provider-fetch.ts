export type WebFontFetch = (url: string, init?: RequestInit) => Promise<Response>

/** The hosts font services answer from: their lists, their stylesheets and their files' index. */
const PROVIDER_HOSTS = new Set([
  'api.fontshare.com',
  'api.fontsource.org',
  'cdn.jsdelivr.net',
  'fonts.bunny.net',
  'fonts.google.com',
  'fonts.googleapis.com'
])

function isProviderURL(url: string): boolean {
  if (!URL.canParse(url)) return false
  const { protocol, hostname } = new URL(url)
  return protocol === 'https:' && PROVIDER_HOSTS.has(hostname)
}

/** `operation`, or the signal's reason as soon as it aborts. */
export async function untilAborted<T>(operation: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return operation
  signal.throwIfAborted()
  const settled = new AbortController()
  const aborted = new Promise<void>((resolve) => {
    signal.addEventListener('abort', () => resolve(), { signal: settled.signal })
  }).then(() => {
    signal.throwIfAborted()
    return operation
  })
  try {
    return await Promise.race([operation, aborted])
  } finally {
    settled.abort()
  }
}

/**
 * The fetch font services are reached through, which the host may set to its own. The service
 * clients call the global `fetch`, so it is replaced while any runs, for the services' own hosts
 * only: the app's other requests keep theirs. Clients run side by side, since one that waits for
 * a long list, or for a service that does not answer, must not hold up the font just chosen.
 */
export class ProviderFetch {
  remote: WebFontFetch | null = null
  #running = 0
  #restore: (() => void) | null = null

  readonly fetch: WebFontFetch = (url, init) => (this.remote ?? fetch)(url, init)

  /**
   * Runs a service client with its requests going through the host's fetch, when there is one.
   * Aborting ends the wait at once; the client then ends by itself, still through that fetch.
   */
  async run<T>(client: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted()
    if (!this.remote) return client()

    this.#running++
    this.#restore ??= this.#replaceFetch()
    const running = Promise.resolve()
      .then(client)
      .finally(() => {
        this.#running--
        if (this.#running > 0) return
        this.#restore?.()
        this.#restore = null
      })
    return untilAborted(running, signal)
  }

  /** Puts the routed fetch in place, and returns what puts the app's back. */
  #replaceFetch(): () => void {
    const appFetch = globalThis.fetch
    const routed = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString()
      return isProviderURL(url) ? (this.remote ?? appFetch)(url, init) : appFetch(input, init)
    }
    // Bun's `fetch` type also asks for a `preconnect`, which no provider calls.
    const replacement = routed as typeof fetch
    globalThis.fetch = replacement
    return () => {
      if (globalThis.fetch === replacement) globalThis.fetch = appFetch
    }
  }
}
