import { hashToken } from '../crypto'
import { HttpError } from '../http'
import type { RelayPhone, RelayRequest, RelayResponse } from './relay'

/**
 * Kalka on a phone: a remote control of the member's Kalka, through the same relay as remote
 * agents. The server says which member and which phone is asking; the app on the computer decides
 * whether that phone is allowed, and answers.
 */

/** What this needs of a relay, whoever holds it. */
export interface PhoneRelay {
  forward(request: RelayRequest, deviceId?: string): Promise<RelayResponse>
}

/** Pictures travel in base64 inside JSON. */
const MAX_PHONE_BYTES = 12 * 1024 * 1024
/** Anything else could run in the page that shows it. */
const ANSWERS = /^(application\/json|image\/(?:png|jpeg|webp))(?:;|$)/

/** A phone makes its secret once and keeps it; the computer only ever sees what is worked out from it. */
export async function phoneOf(request: Request, userId: string): Promise<RelayPhone> {
  const secret = request.headers.get('X-Kalka-Phone') ?? ''
  if (!/^[A-Za-z0-9_-]{32,64}$/.test(secret)) throw new HttpError(400, 'This phone did not say who it is.')
  const hash = await hashToken(`phone:${userId}:${secret}`)
  const name = decodeName(request.headers.get('X-Kalka-Phone-Name') ?? '')
  // Shown on both screens, to tell two phones apart: it proves nothing by itself.
  const code = String(parseInt(hash.slice(-8), 16) % 10_000).padStart(4, '0')
  return { id: hash.slice(0, 32), name, code }
}

function decodeName(text: string): string {
  let name = ''
  try {
    name = decodeURIComponent(text)
  } catch {
    // Not a name a phone of ours sent.
  }
  // It is shown on the computer: no line breaks, control or direction marks.
  return name.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').trim().slice(0, 60) || 'Phone'
}

/** The body, counted as it arrives: a client can misstate or leave out its length. */
async function bodyOf(request: Request): Promise<string> {
  if (!request.body) return ''
  const decoder = new TextDecoder()
  let text = ''
  let size = 0
  for await (const chunk of request.body) {
    size += chunk.byteLength
    if (size > MAX_PHONE_BYTES) throw new HttpError(413, 'This is too large to send.')
    text += decoder.decode(chunk, { stream: true })
  }
  return text + decoder.decode()
}

/** Carries what a phone asks to the member's app on `deviceId`. `path` begins with `/remote/v1/`. */
export async function phoneRequest(relay: PhoneRelay, request: Request, userId: string, deviceId: string, path: string): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') throw new HttpError(405, 'Not allowed.')
  if (!/^\/remote\/v1(?:\/[A-Za-z0-9_-]{1,80}){1,4}$/.test(path)) throw new HttpError(404, 'Not found.')
  const phone = await phoneOf(request, userId)
  const answer = await relay.forward(
    {
      method: request.method,
      path: path + new URL(request.url).search,
      headers: { 'content-type': 'application/json' },
      body: request.method === 'POST' ? await bodyOf(request) : '',
      phone
    },
    deviceId
  )
  const type = answer.headers['content-type'] ?? ''
  const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Kalka-Phone-Code': phone.code }
  if (answer.status === 204) return new Response(null, { status: 204, headers })
  if (!ANSWERS.test(type)) throw new HttpError(502, 'This version of Kalka does not answer phones. Update it.')
  return new Response(answer.base64 ? Uint8Array.from(atob(answer.body), (c) => c.charCodeAt(0)) : answer.body, {
    status: answer.status,
    headers: { ...headers, 'Content-Type': type }
  })
}
