import { isPlainObject } from 'es-toolkit'

import type { Vectorizer } from './services'

function addressIn(file: unknown): string | null {
  if (!isPlainObject(file)) return null
  return typeof file.url === 'string' && file.url ? file.url : null
}

/** What a service calls its results: a list of files, or an answer within the answer. */
function addressAmong(results: unknown): string | null {
  return Array.isArray(results) ? addressIn(results[0]) : drawingAddress(results)
}

/** Where a service's answer says the drawing is; each words it its own way, and may change it. */
export function drawingAddress(answer: unknown): string | null {
  if (!isPlainObject(answer)) return null
  return (
    addressIn(answer.image) ??
    addressAmong(answer.data) ??
    addressAmong(answer.images) ??
    addressIn(answer)
  )
}

/** The address, when it is the service's own: an answer must not send the app anywhere else. */
export function trustedDrawingURL(
  { drawingDomains }: Pick<Vectorizer, 'drawingDomains'>,
  address: string
): URL {
  const url = new URL(address)
  const own = drawingDomains.some((domain) => `.${url.hostname}`.endsWith(`.${domain}`))
  if (url.protocol !== 'https:' || !own) {
    throw new Error('Vectorization provider returned an untrusted download URL')
  }
  return url
}
