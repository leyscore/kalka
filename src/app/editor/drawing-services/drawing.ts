import { attempt, isPlainObject } from 'es-toolkit'

import type { DrawingService } from './services'

/** A drawing as an answer gives it: the SVG itself, or where to fetch it. */
export type AnsweredDrawing = { svg: string } | { url: string }

function drawingIn(file: unknown): AnsweredDrawing | null {
  if (!isPlainObject(file)) return null
  const { svg, url } = file
  if (typeof svg === 'string' && svg) return { svg }
  return typeof url === 'string' && url ? { url } : null
}

/** What a service calls its results: a list of files, or an answer within the answer. */
function drawingAmong(results: unknown): AnsweredDrawing | null {
  return Array.isArray(results) ? drawingIn(results[0]) : answeredDrawing(results)
}

/** The first drawing of a service's answer; each words it its own way, and may change it. */
export function answeredDrawing(answer: unknown): AnsweredDrawing | null {
  if (!isPlainObject(answer)) return null
  return (
    drawingIn(answer.image) ??
    drawingAmong(answer.data) ??
    drawingAmong(answer.images) ??
    drawingIn(answer)
  )
}

/** The address, when it is the service's own: an answer must not send the app anywhere else. */
export function trustedDrawingURL(
  { drawingDomains }: Pick<DrawingService, 'drawingDomains'>,
  address: string
): URL {
  const url = new URL(address)
  const own = drawingDomains.some((domain) => `.${url.hostname}`.endsWith(`.${domain}`))
  if (url.protocol !== 'https:' || !own) {
    throw new Error('The service returned an untrusted download URL')
  }
  return url
}

/** The sentence in a refusal: services wrap theirs in JSON; one sent plain is given as it came. */
export function refusalReason(said: string): string {
  const [, answer] = attempt((): unknown => JSON.parse(said))
  const parts = isPlainObject(answer) ? [answer.message, answer.detail, answer.error] : []
  return parts.find((part) => typeof part === 'string' && part !== '') ?? said.trim()
}
