import { useLocalStorage } from '@vueuse/core'

import { kalkaCloudAI } from '@/app/ai/providers/kalka/availability'
import type { DrawingKeyOrigins } from '@/app/editor/drawing-services/keys'
import type { DrawingServiceID } from '@/app/editor/drawing-services/services'

import type { GenerativeModel, ModelOffer } from './models'

/** What pays for a drawing: the person's key at a service, or their workspace's Kalka credits. */
export type PayerID = DrawingServiceID | 'kalka'

/** A model with one of those that can pay for it. */
export interface Payment {
  payer: PayerID
  offer: ModelOffer
}

/** Kalka credits, where the Cloud takes them for this model: its relay asks OpenRouter. */
function kalkaPayment({ offers }: GenerativeModel): Payment[] {
  const relayed = kalkaCloudAI.value?.images?.models ?? []
  const offer = offers.find(({ openRouterID }) => openRouterID && relayed.includes(openRouterID))
  return offer ? [{ payer: 'kalka', offer }] : []
}

export function paymentsFor(model: GenerativeModel): Payment[] {
  const withKey = model.offers.map((offer): Payment => ({ payer: offer.service, offer }))
  return [...kalkaPayment(model), ...withKey]
}

/** Who the person chose to pay with, whatever the model; empty until they choose. */
export const chosenPayer = useLocalStorage<string>('kalka:generate:payer', '')

/** Who pays: the one chosen when it can, or else credits, or else a key that is there. */
export function paymentOf(model: GenerativeModel, keys: DrawingKeyOrigins): Payment {
  const payments = paymentsFor(model)
  const canPay = ({ payer }: Payment) => payer === 'kalka' || Boolean(keys[payer])
  return (
    payments.find(({ payer }) => payer === chosenPayer.value) ??
    payments.find(canPay) ??
    payments[0]
  )
}
