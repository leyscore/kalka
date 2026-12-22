/** A `fetch` that answers with `handler`. Bun's has a `preconnect` too, which its type asks for. */
export function fetchStub(
  handler: (input: string | URL | Request, init?: BunFetchRequestInit) => Promise<Response>
): typeof fetch {
  return Object.assign(handler, { preconnect: fetch.preconnect })
}
