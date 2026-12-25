import type { DrawingKeyOrigins } from '@/app/editor/drawing-services/keys'
import {
  dataURLOf,
  decoded,
  fileOf,
  isSeeThrough,
  sheetOf
} from '@/app/editor/drawing-services/pixels'
import { jsonRequest, type DrawingRequest } from '@/app/editor/drawing-services/request'

import type { Retouching } from './service'

const PATIENCE_MS = 60_000

/** What cuts a subject out of an image; the first is suggested until the person has a key. */
const REMOVERS = ['fal', 'recraft'] as const
export type RemoverID = (typeof REMOVERS)[number]

export const removerOf = (keys: DrawingKeyOrigins): RemoverID =>
  REMOVERS.find((id) => keys[id]) ?? 'fal'

/** In US dollars an image, about, in December 2026. */
export const REMOVAL_PRICES: Record<RemoverID, number> = { fal: 0.018, recraft: 0.01 }

async function requestOf(service: RemoverID, picture: ImageBitmap): Promise<DrawingRequest> {
  const seeThrough = isSeeThrough(picture)
  const sheet = sheetOf(picture)
  sheet.drawImage(picture, 0, 0)
  if (service === 'fal') {
    return {
      endpoint: 'https://fal.run/bria/rmbg-3',
      patienceMs: PATIENCE_MS,
      ...jsonRequest({ image_url: await dataURLOf(sheet, seeThrough) })
    }
  }
  const type = seeThrough ? 'image/png' : 'image/jpeg'
  const body = new FormData()
  body.append('file', new File([await fileOf(sheet, seeThrough)], 'image', { type }))
  return {
    endpoint: 'https://external.api.recraft.ai/v1/images/removeBackground',
    patienceMs: PATIENCE_MS,
    body
  }
}

/** How the subject of an image is asked to be cut out. */
export async function removalOf(service: RemoverID, bytes: Uint8Array): Promise<Retouching> {
  return {
    request: await requestOf(service, await decoded(bytes)),
    async apply(drawn) {
      ;(await decoded(drawn)).close()
      return drawn
    }
  }
}
