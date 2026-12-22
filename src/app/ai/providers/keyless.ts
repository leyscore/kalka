import type { FetchFunction } from '@/app/http/types'

const CREDENTIAL_HEADERS = ['authorization', 'x-api-key']

/**
 * Requests without the credential headers the SDKs always add, and with what `extra` adds, for
 * a server that takes no key: sending an empty or made-up one may be refused.
 */
export function withoutCredentials(
  fetch: FetchFunction = (input, init) => globalThis.fetch(input, init),
  extra: { headers?: Record<string, string>; credentials?: RequestCredentials } = {}
): FetchFunction {
  return (input, init) => {
    const headers = new Headers(init?.headers)
    for (const name of CREDENTIAL_HEADERS) headers.delete(name)
    for (const [name, value] of Object.entries(extra.headers ?? {})) headers.set(name, value)
    const { credentials = init?.credentials } = extra
    return fetch(input, { ...init, headers, ...(credentials && { credentials }) })
  }
}
