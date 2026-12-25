import { withMaskShown } from './mask'
import type { ModelOffer } from './models'
import type { ImageShape } from './shapes'

const ENDPOINT = 'https://openrouter.ai/api/v1/images'

/** A model as OpenRouter runs it; `details` is what this one is asked beside the words. */
export function throughOpenRouter(
  model: string,
  price: number,
  details: (shape: ImageShape) => object
): ModelOffer {
  return {
    service: 'openrouter',
    price,
    endpoint: ENDPOINT,
    openRouterID: model,
    ask: (prompt, shape) => ({ model, prompt, ...details(shape) })
  }
}

/** The same for a model that can also start from images. */
export function throughOpenRouterFromImages(
  ...offered: Parameters<typeof throughOpenRouter>
): ModelOffer {
  const offer = throughOpenRouter(...offered)
  return {
    ...offer,
    fromImages: {
      endpoint: ENDPOINT,
      ask(words, shape, sources) {
        const { prompt, images } = withMaskShown(words, sources)
        const references = images.map((url) => ({ type: 'image_url', image_url: { url } }))
        return { ...offer.ask(prompt, shape), input_references: references }
      }
    }
  }
}
