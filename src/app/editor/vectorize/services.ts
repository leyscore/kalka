import { useLocalStorage } from '@vueuse/core'
import { fromUint8Array } from 'js-base64'
import { computed } from 'vue'

/** An online service that turns a picture into an SVG drawing, paid with the person's own key. */
export interface Vectorizer {
  name: string
  /** Where the person gets a key. */
  keyURL: string
  keyPlaceholder: string
  endpoint: string
  /** The word before the key in the `Authorization` header. */
  keyScheme: string
  /** Domains the service hands its drawings out from; one from anywhere else is not fetched. */
  drawingDomains: readonly string[]
  /** The request's body for a PNG, with the headers it needs. */
  pack: (png: Uint8Array) => Pick<RequestInit, 'body' | 'headers'>
}

/** The ids are part of saved settings and of the names keys are stored under. */
const VECTORIZERS = {
  recraft: {
    name: 'Recraft',
    keyURL: 'https://www.recraft.ai/profile/api',
    keyPlaceholder: 'Recraft API key',
    endpoint: 'https://external.api.recraft.ai/v1/images/vectorize',
    keyScheme: 'Bearer',
    drawingDomains: ['recraft.ai'],
    pack(png) {
      const body = new FormData()
      body.append('file', new File([new Uint8Array(png)], 'image.png', { type: 'image/png' }))
      return { body }
    }
  },
  fal: {
    name: 'fal.ai',
    keyURL: 'https://fal.ai/dashboard/keys',
    keyPlaceholder: 'fal API key',
    endpoint: 'https://fal.run/fal-ai/recraft/vectorize',
    keyScheme: 'Key',
    drawingDomains: ['fal.media', 'fal.run', 'fal.ai'],
    pack: (png) => ({
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_url: `data:image/png;base64,${fromUint8Array(png)}` })
    })
  }
} satisfies Record<string, Vectorizer>

export type VectorizerID = keyof typeof VECTORIZERS

export const VECTORIZER_IDS: readonly VectorizerID[] = ['recraft', 'fal']

export function vectorizerOf(id: VectorizerID): Vectorizer {
  return VECTORIZERS[id]
}

const remembered = useLocalStorage<string>('kalka:vectorize:provider', 'recraft')

/** The service the person chose; Recraft until then, or when the saved one no longer exists. */
export const chosenVectorizer = computed<VectorizerID>({
  get: () => VECTORIZER_IDS.find((id) => id === remembered.value) ?? 'recraft',
  set: (id) => (remembered.value = id)
})
