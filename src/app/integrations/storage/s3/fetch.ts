import { isTauri } from '@/app/tauri/env'

/** How long a bucket has to answer: a blocked request may otherwise never settle. */
const TIMEOUT_MS = 20_000

type Send = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

/** The desktop's requests leave from outside the page, where no bucket has to allow the site. */
const send: Send = async (input, init) => {
  if (isTauri()) return (await import('@/app/tauri/http')).tauriFetch(input, init)
  // A Request keeps the signal it was made with, unless it is made again.
  return input instanceof Request ? fetch(new Request(input, init)) : fetch(input, init)
}

async function sendWithin(
  timeout: AbortSignal,
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const caller = init?.signal ?? (input instanceof Request ? input.signal : null)
  const signal = caller ? AbortSignal.any([caller, timeout]) : timeout
  try {
    return await send(input, { ...init, signal })
  } catch (error) {
    if (!timeout.aborted) throw error
    throw new Error(
      'Storage request timed out. Check the endpoint URL, network, and bucket CORS settings.',
      { cause: error }
    )
  }
}

/** A request whose whole reply is small enough to be there in time. */
export const storageFetch: Send = (input, init) =>
  sendWithin(AbortSignal.timeout(TIMEOUT_MS), input, init)

/** A document's download: it has to begin in time, and then takes as long as it is large. */
export const storageDownload: Send = async (input, init) => {
  const timeout = new AbortController()
  const alarm = setTimeout(() => timeout.abort(), TIMEOUT_MS)
  try {
    return await sendWithin(timeout.signal, input, init)
  } finally {
    clearTimeout(alarm)
  }
}

/** Headers only the browser may set. */
const BROWSER_HEADERS = new Set(['content-length', 'host'])

/**
 * A document's upload, which nothing hurries. Sent as a Blob, whose size the browser knows, it has
 * the Content-Length that Backblaze B2 insists on.
 */
const upload: Send = async (input, init) => {
  const request = new Request(input, init)
  const body = await request.blob()
  const transfer = new XMLHttpRequest()
  transfer.open(request.method, request.url)
  for (const [name, value] of request.headers) {
    if (!BROWSER_HEADERS.has(name)) transfer.setRequestHeader(name, value)
  }
  return new Promise((resolve, reject) => {
    transfer.addEventListener('load', () => {
      resolve(new Response(transfer.responseText, { status: transfer.status }))
    })
    transfer.addEventListener('error', () => reject(new TypeError('Failed to fetch')))
    transfer.send(body)
  })
}

export const storageUpload: Send = (input, init) =>
  (typeof XMLHttpRequest === 'undefined' ? storageFetch : upload)(input, init)
