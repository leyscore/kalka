import { IS_TAURI } from '@kalka/core/constants'

import { readBoundedBody } from '@/app/document/io/web/body'
import { createTauriFetch } from '@/app/tauri/http'

import { answeredDrawing, refusalReason, trustedDrawingURL } from './drawing'
import type { DrawingService, DrawingSource } from './services'

const KIB = 1024
const MIB = 1024 * KIB
/** An answer can hold the drawing itself, so both may weigh as much. */
const LARGEST_DRAWING = 20 * MIB
const LARGEST_REASON = 4 * KIB
const REASON_LENGTH = 500

const DOWNLOAD_PATIENCE_MS = 30_000
/** The desktop's own limit comes after, so that the one told is always ours. */
const DESKTOP_MARGIN_MS = 1000

/** What is asked of a service. */
export interface DrawingRequest extends Pick<RequestInit, 'body' | 'headers' | 'credentials'> {
  endpoint: string
  /** How long the service may take to draw. */
  patienceMs: number
}

/** The service would not take the key; the person has to give another. */
export class DrawingKeyError extends Error {
  override readonly name = 'DrawingKeyError'
}

class DrawingTimeoutError extends Error {
  override readonly name = 'DrawingTimeoutError'
}

/** One request, sent without cookies unless it asks for them and never redirected, that gives up when nobody answers. */
async function send(url: string, patienceMs: number, init: RequestInit = {}): Promise<Response> {
  const patience = new AbortController()
  const timer = setTimeout(() => patience.abort(), patienceMs)
  const request: RequestInit = {
    credentials: 'omit',
    ...init,
    redirect: 'error',
    signal: patience.signal
  }
  try {
    return IS_TAURI
      ? await createTauriFetch({
          maxResponseBytes: LARGEST_DRAWING,
          timeoutMs: patienceMs + DESKTOP_MARGIN_MS
        })(url, request)
      : await fetch(url, request)
  } catch (error) {
    throw patience.signal.aborted
      ? new DrawingTimeoutError('The service took too long to answer')
      : error
  } finally {
    clearTimeout(timer)
  }
}

async function textOf(response: Response, largest: number, sizeError: string): Promise<string> {
  return new TextDecoder().decode(await readBoundedBody(response, largest, { sizeError }))
}

/** What to tell of a request the service refused, with its own words when it gave some. */
async function refusal({ name, keyRefusals }: DrawingSource, response: Response): Promise<Error> {
  if (keyRefusals.includes(response.status)) {
    return new DrawingKeyError(`${name} API key was rejected`)
  }
  const failed = `Request refused (${response.status})`
  const said = await textOf(response, LARGEST_REASON, 'too long').catch(() => '')
  const reason = refusalReason(said).slice(0, REASON_LENGTH)
  return new Error(reason ? `${failed}: ${reason}` : failed)
}

async function download(
  service: DrawingSource,
  address: string,
  noun: string
): Promise<Uint8Array<ArrayBuffer>> {
  const { href } = trustedDrawingURL(service, address)
  const response = await send(href, DOWNLOAD_PATIENCE_MS).catch((error: unknown) => {
    if (error instanceof DrawingTimeoutError) throw error
    throw new Error(`The ${noun} could not be downloaded. Try again or use the desktop app.`)
  })
  if (!response.ok) throw new Error(`Failed to download the ${noun} (${response.status})`)
  // Where the drawing really came from, once the request was made.
  if (response.url) trustedDrawingURL(service, response.url)
  return readBoundedBody(response, LARGEST_DRAWING, { sizeError: `The ${noun} is too large` })
}

/** Has a service draw, and gives the file it answers with; `noun` names it in what is told. */
export async function requestPicture(
  source: DrawingSource,
  { endpoint, patienceMs, ...asked }: DrawingRequest,
  noun: string
): Promise<Uint8Array<ArrayBuffer>> {
  const { name } = source
  const response = await send(endpoint, patienceMs, { ...asked, method: 'POST' })
  if (!response.ok) throw await refusal(source, response)

  const answer: unknown = JSON.parse(
    await textOf(response, LARGEST_DRAWING, `${name} response is too large`)
  )
  const drawing = answeredDrawing(answer)
  if (!drawing) throw new Error(`${name} returned no ${noun}`)
  return 'file' in drawing ? drawing.file : download(source, drawing.url, noun)
}

/** The request, paid with the person's key. */
export function withKey(
  { keyScheme }: Pick<DrawingService, 'keyScheme'>,
  request: DrawingRequest,
  key: string
): DrawingRequest {
  const headers = new Headers(request.headers)
  headers.set('Authorization', `${keyScheme} ${key}`)
  return { ...request, headers }
}

/** Has a service draw an SVG, and gives its markup. */
export async function requestDrawing(
  service: DrawingService,
  request: DrawingRequest,
  key: string
): Promise<string> {
  const paid = withKey(service, request, key)
  return new TextDecoder().decode(await requestPicture(service, paid, 'SVG'))
}

/** The body and headers of a request in JSON, as most services take it. */
export function jsonRequest(content: object): Pick<DrawingRequest, 'body' | 'headers'> {
  return { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(content) }
}
