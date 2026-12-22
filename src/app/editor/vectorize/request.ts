import { IS_TAURI } from '@kalka/core/constants'

import { readBoundedBody } from '@/app/document/io/web/body'
import { createTauriFetch } from '@/app/tauri/http'

import { drawingAddress, trustedDrawingURL } from './drawing'
import type { Vectorizer } from './services'

const KIB = 1024
const MIB = 1024 * KIB
const LARGEST_PICTURE = 5 * MIB
const LARGEST_ANSWER = MIB
const LARGEST_DRAWING = 20 * MIB
const LARGEST_REASON = 4 * KIB
const REASON_LENGTH = 500

const PATIENCE_MS = 30_000
/** The desktop's own limit comes after, so that the one told is always ours. */
const DESKTOP_PATIENCE_MS = PATIENCE_MS + 1000

/** The service would not take the key; the person has to give another. */
export class VectorizerKeyError extends Error {
  override readonly name = 'VectorizerKeyError'
}

class VectorizerTimeoutError extends Error {
  override readonly name = 'VectorizerTimeoutError'
}

/** One request, sent without cookies and never redirected, that gives up when nobody answers. */
async function send(url: string, largest: number, init: RequestInit = {}): Promise<Response> {
  const patience = new AbortController()
  const timer = setTimeout(() => patience.abort(), PATIENCE_MS)
  const request: RequestInit = {
    ...init,
    credentials: 'omit',
    redirect: 'error',
    signal: patience.signal
  }
  try {
    return IS_TAURI
      ? await createTauriFetch({ maxResponseBytes: largest, timeoutMs: DESKTOP_PATIENCE_MS })(
          url,
          request
        )
      : await fetch(url, request)
  } catch (error) {
    throw patience.signal.aborted
      ? new VectorizerTimeoutError('Vectorization request timed out')
      : error
  } finally {
    clearTimeout(timer)
  }
}

async function textOf(response: Response, largest: number, sizeError: string): Promise<string> {
  return new TextDecoder().decode(await readBoundedBody(response, largest, { sizeError }))
}

/** What to tell of a request the service refused, with its own words when it gave some. */
async function refusal(name: string, response: Response): Promise<Error> {
  if (response.status === 401 || response.status === 403) {
    return new VectorizerKeyError(`${name} API key was rejected`)
  }
  const failed = `${name} vectorization failed (${response.status})`
  const said = await textOf(response, LARGEST_REASON, 'too long').catch(() => '')
  const reason = said.trim().slice(0, REASON_LENGTH)
  return new Error(reason ? `${failed}: ${reason}` : failed)
}

async function download(vectorizer: Vectorizer, address: string): Promise<string> {
  const { href } = trustedDrawingURL(vectorizer, address)
  const response = await send(href, LARGEST_DRAWING).catch((error: unknown) => {
    if (error instanceof VectorizerTimeoutError) throw error
    throw new Error('Vectorized SVG could not be downloaded. Try again or use the desktop app.')
  })
  if (!response.ok) throw new Error(`Failed to download vectorized SVG (${response.status})`)
  // Where the drawing really came from, once the request was made.
  if (response.url) trustedDrawingURL(vectorizer, response.url)
  return textOf(response, LARGEST_DRAWING, 'Vectorized SVG is too large')
}

/** Has a service draw a PNG again as SVG. */
export async function requestDrawing(
  vectorizer: Vectorizer,
  png: Uint8Array,
  key: string
): Promise<string> {
  if (png.byteLength > LARGEST_PICTURE) throw new Error('Image is too large to vectorize')
  const { name, endpoint, keyScheme, pack } = vectorizer
  const { headers: described, body } = pack(png)
  const headers = new Headers(described)
  headers.set('Authorization', `${keyScheme} ${key}`)
  const response = await send(endpoint, LARGEST_ANSWER, {
    method: 'POST',
    headers,
    body
  })
  if (!response.ok) throw await refusal(name, response)

  const answer: unknown = JSON.parse(
    await textOf(response, LARGEST_ANSWER, `${name} response is too large`)
  )
  const address = drawingAddress(answer)
  if (!address) throw new Error(`${name} returned no SVG URL`)
  return download(vectorizer, address)
}
