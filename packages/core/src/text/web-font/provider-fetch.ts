import { Mutex } from 'es-toolkit/promise'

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
 * clients call the global `fetch`, so it is replaced while one runs, one client at a time, and
 * for the services' own hosts only: the app's other requests keep theirs.
 */
export class ProviderFetch {
  remote: WebFontFetch | null = null
  readonly #turn = new Mutex()

  readonly fetch: WebFontFetch = (url, init) => (this.remote ?? fetch)(url, init)

  /** Runs a service client with its requests going through the host's fetch, when there is one. */
  async run<T>(client: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const { remote } = this
    if (!remote) return client()

    const turn = this.#turn.acquire()
    try {
      await untilAborted(turn, signal)
    } catch (error) {
      void turn.then(() => this.#turn.release())
      throw error
    }

    const appFetch = globalThis.fetch
    const routed = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString()
      if (!isProviderURL(url)) return appFetch(input, init)
      signal?.throwIfAborted()
      return remote(url, { ...init, signal: signal ?? init?.signal })
    }
    // Bun's `fetch` type also asks for a `preconnect`, which no provider calls.
    const replacement = routed as typeof fetch
    globalThis.fetch = replacement
    try {
      return await untilAborted(client(), signal)
    } finally {
      if (globalThis.fetch === replacement) globalThis.fetch = appFetch
      this.#turn.release()
    }
  }
}
