import { modelChoice, type GenerativeModel, type ModelOffer } from './models'
import { throughOpenRouter } from './openrouter'

function throughQuiver(model: string, price: number): ModelOffer {
  const endpoint = 'https://api.quiver.ai/v1/svgs/generations'
  return { service: 'quiver', price, endpoint, ask: (prompt) => ({ model, prompt }) }
}

function throughRecraft(model: string, price: number): ModelOffer {
  const endpoint = 'https://external.api.recraft.ai/v1/images/generations/vector'
  return { service: 'recraft', price, endpoint, ask: (prompt) => ({ model, prompt }) }
}

const ARROW: GenerativeModel = {
  id: 'arrow-2.5',
  name: 'Arrow 2.5',
  strength: 'svgModelBalanced',
  offers: [throughQuiver('arrow-2.5', 0.08)]
}

/** Prices are the services' own of December 2026. */
export const svgModels = modelChoice(
  'kalka:generate-svg:model',
  [
    {
      id: 'arrow-2.5-telos',
      name: 'Arrow 2.5 Telos',
      strength: 'modelFinest',
      offers: [throughQuiver('arrow-2.5-telos', 0.12)]
    },
    ARROW,
    {
      id: 'recraft-v4.1-vector',
      name: 'Recraft V4.1 Vector',
      strength: 'svgModelFlat',
      offers: [
        throughOpenRouter('recraft/recraft-v4.1-vector', 0.08, () => ({})),
        throughRecraft('recraftv4_1_vector', 0.08)
      ]
    },
    {
      id: 'recraft-v4.1-pro-vector',
      name: 'Recraft V4.1 Pro Vector',
      strength: 'svgModelRich',
      offers: [
        throughOpenRouter('recraft/recraft-v4.1-pro-vector', 0.3, () => ({})),
        throughRecraft('recraftv4_1_pro_vector', 0.3)
      ]
    },
    {
      id: 'ideogram-vector',
      name: 'Ideogram Vector',
      strength: 'svgModelLogo',
      offers: [
        {
          service: 'fal',
          price: 0.16,
          endpoint: 'https://fal.run/ideogram/vector/text-to-vector',
          ask: (prompt) => ({ prompt })
        }
      ]
    }
  ],
  ARROW
)
