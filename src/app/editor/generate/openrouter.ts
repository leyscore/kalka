import type { ModelOffer } from './models'
import type { ImageShape } from './shapes'

/** A model as OpenRouter runs it; `details` is what this one is asked beside the words. */
export function throughOpenRouter(
  model: string,
  price: number,
  details: (shape: ImageShape) => object
): ModelOffer {
  return {
    service: 'openrouter',
    price,
    endpoint: 'https://openrouter.ai/api/v1/images',
    openRouterID: model,
    ask: (prompt, shape) => ({ model, prompt, ...details(shape) })
  }
}
