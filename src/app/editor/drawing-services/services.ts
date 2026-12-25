/** An online service that answers with SVG drawings, paid with the person's own key. */
export interface DrawingService {
  name: string
  /** Where the person gets a key. */
  keyURL: string
  keyPlaceholder: string
  /** The word before the key in the `Authorization` header. */
  keyScheme: string
  /** Domains the service hands its drawings out from; one from anywhere else is not fetched. */
  drawingDomains: readonly string[]
}

/** The ids are part of saved settings and of the names keys are stored under. */
const SERVICES = {
  recraft: {
    name: 'Recraft',
    keyURL: 'https://www.recraft.ai/profile/api',
    keyPlaceholder: 'Recraft API key',
    keyScheme: 'Bearer',
    drawingDomains: ['recraft.ai']
  },
  fal: {
    name: 'fal.ai',
    keyURL: 'https://fal.ai/dashboard/keys',
    keyPlaceholder: 'fal API key',
    keyScheme: 'Key',
    drawingDomains: ['fal.media', 'fal.run', 'fal.ai']
  },
  quiver: {
    name: 'Quiver',
    keyURL: 'https://platform.quiver.ai/api-keys',
    keyPlaceholder: 'Quiver API key',
    keyScheme: 'Bearer',
    drawingDomains: ['quiver.ai']
  }
} satisfies Record<string, DrawingService>

export type DrawingServiceID = keyof typeof SERVICES

export const DRAWING_SERVICE_IDS: readonly DrawingServiceID[] = ['recraft', 'fal', 'quiver']

export function drawingServiceOf(id: DrawingServiceID): DrawingService {
  return SERVICES[id]
}
