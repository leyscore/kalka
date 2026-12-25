/** Whoever draws what is asked and answers with it. */
export interface DrawingSource {
  name: string
  /** Domains it hands its drawings out from; one from anywhere else is not fetched. */
  drawingDomains: readonly string[]
  /** The statuses that say it would not take the key. */
  keyRefusals: readonly number[]
}

/** An online service that draws SVGs or images, paid with the person's own key. */
export interface DrawingService extends DrawingSource {
  /** Where the person gets a key. */
  keyURL: string
  keyPlaceholder: string
  /** The word before the key in the `Authorization` header. */
  keyScheme: string
}

const REFUSED = [401, 403]

/** The ids are part of saved settings and of the names keys are stored under. */
const SERVICES = {
  recraft: {
    name: 'Recraft',
    keyURL: 'https://www.recraft.ai/profile/api',
    keyPlaceholder: 'Recraft API key',
    keyScheme: 'Bearer',
    drawingDomains: ['recraft.ai'],
    keyRefusals: REFUSED
  },
  fal: {
    name: 'fal.ai',
    keyURL: 'https://fal.ai/dashboard/keys',
    keyPlaceholder: 'fal API key',
    keyScheme: 'Key',
    drawingDomains: ['fal.media', 'fal.run', 'fal.ai'],
    keyRefusals: REFUSED
  },
  quiver: {
    name: 'Quiver',
    keyURL: 'https://platform.quiver.ai/api-keys',
    keyPlaceholder: 'Quiver API key',
    keyScheme: 'Bearer',
    drawingDomains: ['quiver.ai'],
    keyRefusals: REFUSED
  },
  openrouter: {
    name: 'OpenRouter',
    keyURL: 'https://openrouter.ai/settings/keys',
    keyPlaceholder: 'OpenRouter API key',
    keyScheme: 'Bearer',
    // Its answers hold the drawing itself.
    drawingDomains: [],
    // It answers 403 to words its moderation turns down.
    keyRefusals: [401]
  }
} satisfies Record<string, DrawingService>

export type DrawingServiceID = keyof typeof SERVICES

export const DRAWING_SERVICE_IDS: readonly DrawingServiceID[] = [
  'openrouter',
  'fal',
  'recraft',
  'quiver'
]

export function drawingServiceOf(id: DrawingServiceID): DrawingService {
  return SERVICES[id]
}
