import { modelChoice, type GenerativeModel } from './models'

const QUIVER = 'https://api.quiver.ai/v1/svgs/generations'
const RECRAFT = 'https://external.api.recraft.ai/v1/images/generations/vector'

const ARROW: GenerativeModel = {
  id: 'arrow-2.5',
  name: 'Arrow 2.5',
  service: 'quiver',
  price: 0.08,
  strength: 'svgModelBalanced',
  endpoint: QUIVER,
  ask: (prompt) => ({ model: 'arrow-2.5', prompt })
}

/** Prices are the services' own of December 2026. */
export const svgModels = modelChoice(
  'kalka:generate-svg:model',
  [
    {
      id: 'arrow-2.5-telos',
      name: 'Arrow 2.5 Telos',
      service: 'quiver',
      price: 0.12,
      strength: 'modelFinest',
      endpoint: QUIVER,
      ask: (prompt) => ({ model: 'arrow-2.5-telos', prompt })
    },
    ARROW,
    {
      id: 'recraft-v4.1-vector',
      name: 'Recraft V4.1 Vector',
      service: 'recraft',
      price: 0.08,
      strength: 'svgModelFlat',
      endpoint: RECRAFT,
      ask: (prompt) => ({ model: 'recraftv4_1_vector', prompt })
    },
    {
      id: 'recraft-v4.1-pro-vector',
      name: 'Recraft V4.1 Pro Vector',
      service: 'recraft',
      price: 0.3,
      strength: 'svgModelRich',
      endpoint: RECRAFT,
      ask: (prompt) => ({ model: 'recraftv4_1_pro_vector', prompt })
    },
    {
      id: 'ideogram-vector',
      name: 'Ideogram Vector',
      service: 'fal',
      price: 0.16,
      strength: 'svgModelLogo',
      endpoint: 'https://fal.run/ideogram/vector/text-to-vector',
      ask: (prompt) => ({ prompt })
    }
  ],
  ARROW
)
