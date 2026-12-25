import {
  KALKA_RELAY_REQUEST,
  kalkaCloudAI,
  kalkaRelayURL
} from '@/app/ai/providers/kalka/availability'
import { keyOrAsk } from '@/app/editor/drawing-services/failure'
import {
  jsonRequest,
  requestPicture,
  withKey,
  type DrawingRequest
} from '@/app/editor/drawing-services/request'
import { drawingServiceOf, type DrawingSource } from '@/app/editor/drawing-services/services'

import { drawWithChatGPT } from './chatgpt'
import type { DrawingSources, ModelOffer } from './models'
import type { Payment } from './payers'
import type { ImageShape } from './shapes'

/** The best models think for minutes before they draw. */
const PATIENCE_MS = 300_000

export function generationRequest(
  { endpoint, ask, fromImages }: ModelOffer,
  prompt: string,
  shape: ImageShape,
  sources?: DrawingSources
): DrawingRequest {
  if (!sources) return { endpoint, patienceMs: PATIENCE_MS, ...jsonRequest(ask(prompt, shape)) }
  if (!fromImages) throw new Error('This model cannot start from an image')
  const content = fromImages.ask(prompt, shape, sources)
  return { endpoint: fromImages.endpoint, patienceMs: PATIENCE_MS, ...jsonRequest(content) }
}

/** Kalka Cloud's relay, which answers as OpenRouter does. */
const KALKA: DrawingSource = { name: 'Kalka AI', drawingDomains: [], keyRefusals: [] }

/** What is asked of a model. */
export interface DrawingBrief {
  prompt: string
  shape: ImageShape
  sources?: DrawingSources
}

type Draw = () => Promise<Uint8Array<ArrayBuffer>>

/** How it is drawn once paid; null when the key it takes is missing, which the person is told. */
export async function paidDrawing(
  payment: Payment,
  { prompt, shape, sources }: DrawingBrief,
  noun: string
): Promise<Draw | null> {
  if (payment.payer === 'chatgpt') return () => drawWithChatGPT(prompt, shape, PATIENCE_MS, sources)
  const { payer, offer } = payment
  const request = generationRequest(offer, prompt, shape, sources)
  if (payer === 'kalka') {
    const cloud = kalkaCloudAI.value
    if (!cloud) throw new Error('Sign in to Kalka Cloud again')
    const { credentials, headers } = KALKA_RELAY_REQUEST
    const endpoint = `${kalkaRelayURL(cloud)}/images`
    const described = { ...Object.fromEntries(new Headers(request.headers)), ...headers }
    const relayed = { ...request, endpoint, credentials, headers: described }
    return () => requestPicture(KALKA, relayed, noun)
  }
  const service = drawingServiceOf(payer)
  const key = await keyOrAsk(payer)
  return key ? () => requestPicture(service, withKey(service, request, key), noun) : null
}
