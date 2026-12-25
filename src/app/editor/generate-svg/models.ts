import { useLocalStorage } from '@vueuse/core'
import { computed } from 'vue'

import { jsonRequest, type DrawingRequest } from '@/app/editor/drawing-services/request'
import type { DrawingServiceID } from '@/app/editor/drawing-services/services'

/** A model that draws an SVG from words. */
export interface SVGModel {
  name: string
  service: DrawingServiceID
  /** What a drawing costs in US dollars, about: some bill by the length of the answer. */
  price: number
  /** What it is best at, as a key of the messages. */
  strength: 'svgModelFinest' | 'svgModelBalanced' | 'svgModelFlat' | 'svgModelRich' | 'svgModelLogo'
  endpoint: string
  /** What the service is sent for a request. */
  ask: (prompt: string) => object
}

const QUIVER = 'https://api.quiver.ai/v1/svgs/generations'
const RECRAFT = 'https://external.api.recraft.ai/v1/images/generations/vector'

/** The ids are saved as the person's choice. Prices are the services' own of December 2026. */
const MODELS = {
  'arrow-2.5-telos': {
    name: 'Arrow 2.5 Telos',
    service: 'quiver',
    price: 0.12,
    strength: 'svgModelFinest',
    endpoint: QUIVER,
    ask: (prompt) => ({ model: 'arrow-2.5-telos', prompt })
  },
  'arrow-2.5': {
    name: 'Arrow 2.5',
    service: 'quiver',
    price: 0.08,
    strength: 'svgModelBalanced',
    endpoint: QUIVER,
    ask: (prompt) => ({ model: 'arrow-2.5', prompt })
  },
  'recraft-v4.1-vector': {
    name: 'Recraft V4.1 Vector',
    service: 'recraft',
    price: 0.08,
    strength: 'svgModelFlat',
    endpoint: RECRAFT,
    ask: (prompt) => ({ model: 'recraftv4_1_vector', prompt })
  },
  'recraft-v4.1-pro-vector': {
    name: 'Recraft V4.1 Pro Vector',
    service: 'recraft',
    price: 0.3,
    strength: 'svgModelRich',
    endpoint: RECRAFT,
    ask: (prompt) => ({ model: 'recraftv4_1_pro_vector', prompt })
  },
  'ideogram-vector': {
    name: 'Ideogram Vector',
    service: 'fal',
    price: 0.16,
    strength: 'svgModelLogo',
    endpoint: 'https://fal.run/ideogram/vector/text-to-vector',
    ask: (prompt) => ({ prompt })
  }
} satisfies Record<string, SVGModel>

export type SVGModelID = keyof typeof MODELS

export const SVG_MODEL_IDS: readonly SVGModelID[] = [
  'arrow-2.5-telos',
  'arrow-2.5',
  'recraft-v4.1-vector',
  'recraft-v4.1-pro-vector',
  'ideogram-vector'
]
const DEFAULT_MODEL: SVGModelID = 'arrow-2.5'

/** The best models think for minutes before they draw. */
const PATIENCE_MS = 300_000

export function svgModelOf(id: SVGModelID): SVGModel {
  return MODELS[id]
}

export function generationRequest(id: SVGModelID, prompt: string): DrawingRequest {
  const { endpoint, ask } = svgModelOf(id)
  return { endpoint, patienceMs: PATIENCE_MS, ...jsonRequest(ask(prompt)) }
}

const remembered = useLocalStorage<string>('kalka:generate-svg:model', DEFAULT_MODEL)

/** The model the person chose; the default until then, or when the saved one no longer exists. */
export const chosenSVGModel = computed<SVGModelID, string>({
  get: () => SVG_MODEL_IDS.find((id) => id === remembered.value) ?? DEFAULT_MODEL,
  set: (id) => (remembered.value = id)
})
