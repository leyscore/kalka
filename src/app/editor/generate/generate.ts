import {
  KALKA_RELAY_REQUEST,
  kalkaCloudAI,
  kalkaRelayURL
} from '@/app/ai/providers/kalka/availability'
import type { EditorStore } from '@/app/editor/active-store'
import { keyOrAsk, tellDrawingFailure } from '@/app/editor/drawing-services/failure'
import { drawingKeyOrigins } from '@/app/editor/drawing-services/keys'
import {
  jsonRequest,
  requestPicture,
  withKey,
  type DrawingRequest
} from '@/app/editor/drawing-services/request'
import { drawingServiceOf, type DrawingSource } from '@/app/editor/drawing-services/services'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'
import { countUsage } from '@/app/usage'

import { drawWithChatGPT } from './chatgpt'
import { generateDialog } from './dialog'
import { kindOf, type GeneratedKind } from './kinds'
import type { ModelOffer } from './models'
import { paymentOf, type Payment } from './payers'
import { chosenShape, type ImageShape } from './shapes'
import { fillSpot, type Spot } from './spot'
import { inStyle, type StyleChoice } from './styles'

const LONGEST_NAME = 40

/** The best models think for minutes before they draw. */
const PATIENCE_MS = 300_000

export function generationRequest(
  { endpoint, ask }: ModelOffer,
  prompt: string,
  shape: ImageShape
): DrawingRequest {
  return { endpoint, patienceMs: PATIENCE_MS, ...jsonRequest(ask(prompt, shape)) }
}

/** Kalka Cloud's relay, which answers as OpenRouter does. */
const KALKA: DrawingSource = { name: 'Kalka AI', drawingDomains: [], keyRefusals: [] }

type Draw = () => Promise<Uint8Array<ArrayBuffer>>

/** How it is drawn once paid; null when the key it takes is missing, which the person is told. */
async function paidDrawing(
  payment: Payment,
  prompt: string,
  shape: ImageShape,
  noun: string
): Promise<Draw | null> {
  if (payment.payer === 'chatgpt') return () => drawWithChatGPT(prompt, shape, PATIENCE_MS)
  const { payer, offer } = payment
  const request = generationRequest(offer, prompt, shape)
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

/**
 * Has the model chosen for this kind draw what is asked, and puts it in the document in the
 * spot it is for, or in the middle of the view. The person goes on working meanwhile, and what
 * was asked stays in the dialog until it is drawn.
 */
export async function generate(
  store: EditorStore,
  kind: GeneratedKind,
  asked: string,
  {
    shape = chosenShape.value,
    spot = null,
    style = 'auto'
  }: { shape?: ImageShape; spot?: Spot | null; style?: StyleChoice } = {}
): Promise<void> {
  const prompt = asked.trim()
  if (!prompt) return
  const say = notificationMessages.get()
  const { choice, noun, place } = kindOf(kind)
  const model = choice.model.value
  const { name } = model
  const payment = paymentOf(model, await drawingKeyOrigins())
  try {
    const draw = await paidDrawing(payment, inStyle(style, prompt), shape, noun)
    if (!draw) return
    const progress = toast.startProgress(say.modelDrawing({ model: name }))
    const drawn = await draw().finally(progress.dismiss)
    countUsage({ provider: payment.payer, model: model.id, conversation: null, replies: 1 })
    // The spot may have been deleted meanwhile.
    const placed =
      spot && store.graph.getNode(spot.id)
        ? await fillSpot(store, spot, drawn)
        : await place(store, drawn, prompt.slice(0, LONGEST_NAME).trim())
    if (!placed) {
      throw new Error(`The answer is not an ${noun} that can be read`)
    }
    const { prompts } = generateDialog
    if (prompts.value[kind].trim() === prompt) prompts.value[kind] = ''
    toast.info(kind === 'svg' ? say.svgGenerated : say.imageGenerated)
  } catch (error) {
    const { payer } = payment
    const service = payer === 'kalka' || payer === 'chatgpt' ? null : payer
    tellDrawingFailure(service, error, (reason) =>
      say.modelDrawFailed({ model: name, error: reason })
    )
  }
}
