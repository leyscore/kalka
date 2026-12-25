import { useLocalStorage } from '@vueuse/core'
import { fromUint8Array } from 'js-base64'
import { computed } from 'vue'

import { jsonRequest, type DrawingRequest } from '@/app/editor/drawing-services/request'
import type { DrawingServiceID } from '@/app/editor/drawing-services/services'

const MIB = 1024 * 1024
const LARGEST_PICTURE = 5 * MIB
const PATIENCE_MS = 30_000
/** Quiver draws with a language model, which takes its time. */
const MODEL_PATIENCE_MS = 300_000

export type VectorizerID = Exclude<DrawingServiceID, 'openrouter'>
export const VECTORIZER_IDS: readonly VectorizerID[] = ['recraft', 'fal', 'quiver']

/** How each service is asked to draw a PNG again as SVG. */
const REQUESTS: Record<VectorizerID, (png: Uint8Array) => DrawingRequest> = {
  recraft(png) {
    const body = new FormData()
    body.append('file', new File([new Uint8Array(png)], 'image.png', { type: 'image/png' }))
    const endpoint = 'https://external.api.recraft.ai/v1/images/vectorize'
    return { endpoint, patienceMs: PATIENCE_MS, body }
  },
  fal: (png) => ({
    endpoint: 'https://fal.run/fal-ai/recraft/vectorize',
    patienceMs: PATIENCE_MS,
    ...jsonRequest({ image_url: `data:image/png;base64,${fromUint8Array(png)}` })
  }),
  quiver: (png) => ({
    endpoint: 'https://api.quiver.ai/v1/svgs/vectorizations',
    patienceMs: MODEL_PATIENCE_MS,
    ...jsonRequest({ model: 'arrow-2.5', image: { base64: fromUint8Array(png) } })
  })
}

export function vectorizeRequest(service: VectorizerID, png: Uint8Array): DrawingRequest {
  if (png.byteLength > LARGEST_PICTURE) throw new Error('Image is too large to vectorize')
  return REQUESTS[service](png)
}

const remembered = useLocalStorage<string>('kalka:vectorize:provider', 'recraft')

/** The service the person chose; Recraft until then, or when the saved one no longer exists. */
export const chosenVectorizer = computed<VectorizerID, string>({
  get: () => VECTORIZER_IDS.find((id) => id === remembered.value) ?? 'recraft',
  set: (id) => (remembered.value = id)
})
