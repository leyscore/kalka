import type { invoke as Invoke } from '@tauri-apps/api/core'

import { randomHex } from '@kalka/scene-graph/random'

import type { FetchFunction } from '@/app/http/types'

// --- What the page and the main process send each other ---

interface ProxyHttpHeader {
  name: string
  value: string
}

/** What both ways of asking send: the request, and how much may come back. */
interface ProxyHttpRequestBase {
  url: string
  method: string
  headers: ProxyHttpHeader[]
  body: number[] | undefined
  follow_redirects: boolean
  max_response_bytes: number | undefined
}

export interface ProxyHttpRequest extends ProxyHttpRequestBase {
  /** How long the whole response may take. */
  timeout_ms: number | undefined
}

export interface ProxyHttpStreamRequest extends ProxyHttpRequestBase {
  /** Names the stream in the reads that follow. */
  id: string
  /** How long the server may stay silent. */
  idle_timeout_ms: number | undefined
}

interface ProxyHttpStreamHead {
  status: number
  headers: ProxyHttpHeader[]
  url: string
}

export interface ProxyHttpResponse extends ProxyHttpStreamHead {
  body: number[]
}

export type ProxyHttpStreamRead = { done: true } | { done: false; chunk: number[] }

// --- Aborting ---

function reasonOf({ reason }: AbortSignal): Error {
  return reason instanceof Error
    ? reason
    : new DOMException('The operation was aborted', 'AbortError')
}

/** Waits for `promise` unless `signal` aborts first; the bridge itself cannot take a call back. */
export async function withAbortSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  const settled = new AbortController()
  const aborted = new Promise<never>((_resolve, reject) => {
    const abort = () => reject(reasonOf(signal))
    if (signal.aborted) abort()
    else signal.addEventListener('abort', abort, { once: true, signal: settled.signal })
  })
  try {
    // The abort comes first, so that it wins over an answer that is already there.
    return await Promise.race([aborted, promise])
  } catch (error) {
    // The bridge can reject with a bare message.
    if (error instanceof Error) throw error
    throw new Error('Desktop HTTP request failed', { cause: error })
  } finally {
    settled.abort()
  }
}

// --- Requests through the main process ---

export interface TauriFetchOptions {
  timeoutMs?: number
  maxResponseBytes?: number
  nativeFetch?: FetchFunction
  /**
   * Streams the body as the server writes it instead of after it ends. `timeoutMs` is then how
   * long the server may stay silent, not how long the whole response may take.
   */
  stream?: boolean
}

/** The bridge, and the request in the form it takes. */
interface PreparedRequest {
  invoke: typeof Invoke
  signal: AbortSignal
  base: ProxyHttpRequestBase
  /** `timeoutMs`, whose meaning depends on how the response is read. */
  patience: number | undefined
}

/** Statuses whose responses may not have a body, not even an empty one. */
const WITHOUT_BODY: ReadonlySet<number> = new Set([204, 205, 304])

/** The page's own fetch, from before anything can replace it. */
const pageFetch: FetchFunction = globalThis.fetch.bind(globalThis)

/** Whether a request is the bridge's own, which must not go through the bridge. */
function isBridgeRequest(input: RequestInfo | URL): boolean {
  const { protocol, hostname } = new URL(input instanceof Request ? input.url : input)
  if (protocol === 'ipc:') return true
  return /^https?:$/.test(protocol) && hostname === 'ipc.localhost'
}

async function prepare(
  request: Request,
  { maxResponseBytes, timeoutMs }: TauriFetchOptions
): Promise<PreparedRequest> {
  const { signal } = request
  signal.throwIfAborted()
  const { invoke } = await import('@tauri-apps/api/core')
  signal.throwIfAborted()
  // Read before the body: a form's boundary is a header made with it.
  const headers = Array.from(request.headers, ([name, value]) => ({ name, value }))
  const body = request.body ? Array.from(new Uint8Array(await request.arrayBuffer())) : undefined
  signal.throwIfAborted()
  const base = {
    url: request.url,
    method: request.method,
    headers,
    body,
    follow_redirects: request.redirect === 'follow',
    max_response_bytes: maxResponseBytes
  }
  return { invoke, signal, base, patience: timeoutMs }
}

/** A response with the address it came from, which a page's own code cannot give one. */
function responseOf({ status, headers, url }: ProxyHttpStreamHead, body: BodyInit | null) {
  const pairs = headers.map(({ name, value }): [string, string] => [name, value])
  const response = new Response(WITHOUT_BODY.has(status) ? null : body, { status, headers: pairs })
  return Object.defineProperty(response, 'url', { value: url })
}

async function fetchWhole({ invoke, signal, base, patience }: PreparedRequest): Promise<Response> {
  const request: ProxyHttpRequest = { ...base, timeout_ms: patience }
  const answer = await withAbortSignal(
    invoke<ProxyHttpResponse>('proxy_http_request', { request }),
    signal
  )
  return responseOf(answer, Uint8Array.from(answer.body))
}

/**
 * The main process holds the response; the body is pulled from it a chunk at a time, and
 * aborting the request or cancelling the body closes it there too.
 */
async function fetchStream({ invoke, signal, base, patience }: PreparedRequest): Promise<Response> {
  const id = randomHex(16)
  // Aborted once the main process has nothing left to close.
  const ended = new AbortController()
  const close = () => {
    if (ended.signal.aborted) return
    ended.abort()
    void invoke('proxy_http_stream_cancel', { id }).catch(() => undefined)
  }
  signal.addEventListener('abort', close, { once: true, signal: ended.signal })

  const request: ProxyHttpStreamRequest = { ...base, id, idle_timeout_ms: patience }
  const opening = invoke<ProxyHttpStreamHead>('proxy_http_stream_open', { request })
  const head = await withAbortSignal(opening, signal).catch((error: unknown) => {
    close()
    throw error
  })
  if (WITHOUT_BODY.has(head.status)) {
    close()
    return responseOf(head, null)
  }

  const pull = async (controller: ReadableStreamDefaultController<Uint8Array>) => {
    try {
      const reading = invoke<ProxyHttpStreamRead>('proxy_http_stream_read', { id })
      const read = await withAbortSignal(reading, signal)
      if (!read.done) {
        controller.enqueue(Uint8Array.from(read.chunk))
        return
      }
      controller.close()
    } catch (error) {
      if (signal.aborted) close()
      controller.error(error)
    }
    // Read to its end or failed, the stream is closed in the main process already.
    ended.abort()
  }
  return responseOf(head, new ReadableStream({ pull, cancel: close }))
}

/** A `fetch` that the desktop app's main process carries out, free of the page's CORS limits. */
export function createTauriFetch(options: TauriFetchOptions = {}): FetchFunction {
  const { nativeFetch = pageFetch, stream = false } = options
  return async (input, init) => {
    if (isBridgeRequest(input)) return nativeFetch(input, init)
    const prepared = await prepare(new Request(input, init), options)
    return stream ? fetchStream(prepared) : fetchWhole(prepared)
  }
}

export function tauriFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
  maxResponseBytes?: number,
  timeoutMs?: number
): Promise<Response> {
  return createTauriFetch({ maxResponseBytes, timeoutMs })(input, init)
}
