import { modelChoice, type GenerativeModel } from './models'
import { pixelsOf } from './shapes'

const FAL = 'https://fal.run'
const RECRAFT = 'https://external.api.recraft.ai/v1/images/generations'

const NANO_BANANA: GenerativeModel = {
  id: 'nano-banana-3',
  name: 'Nano Banana 3',
  service: 'fal',
  price: 0.05,
  strength: 'imageModelVersatile',
  endpoint: `${FAL}/google/nano-banana-3`,
  ask: (prompt, shape) => ({ prompt, aspect_ratio: shape, output_format: 'png' })
}

/** Prices are the services' own of December 2026, for the sizes asked here. */
export const imageModels = modelChoice(
  'kalka:generate-image:model',
  [
    NANO_BANANA,
    {
      id: 'gpt-image-2.6-sunburst',
      name: 'GPT Image 2.6 Sunburst',
      service: 'fal',
      price: 0.05,
      strength: 'modelFinest',
      endpoint: `${FAL}/openai/gpt-image-2.6/sunburst/text-to-image`,
      ask: (prompt, shape) => ({ prompt, image_size: pixelsOf(shape), output_format: 'png' })
    },
    {
      id: 'seedream-5.5',
      name: 'Seedream 5.5',
      service: 'fal',
      price: 0.03,
      strength: 'imageModelText',
      endpoint: `${FAL}/bytedance/seedream/v5.5/text-to-image`,
      ask: (prompt, shape) => ({ prompt, image_size: pixelsOf(shape), output_format: 'png' })
    },
    {
      id: 'flux-3-klein',
      name: 'FLUX.3 Klein',
      service: 'fal',
      price: 0.01,
      strength: 'imageModelDraft',
      endpoint: `${FAL}/blackforestlabs/flux-3/klein/text-to-image`,
      ask: (prompt, shape) => ({ prompt, image_size: pixelsOf(shape), output_format: 'png' })
    },
    {
      id: 'recraft-v4.1',
      name: 'Recraft V4.1',
      service: 'recraft',
      price: 0.035,
      strength: 'imageModelStyle',
      endpoint: RECRAFT,
      ask: (prompt, size) => ({ model: 'recraftv4_1', prompt, size, image_format: 'png' })
    },
    {
      id: 'recraft-v4.1-flash-v2',
      name: 'Recraft V4.1 Flash V2',
      service: 'recraft',
      price: 0.007,
      strength: 'imageModelInstant',
      endpoint: RECRAFT,
      ask: (prompt, size) => ({ model: 'recraftv4_1_flash_v2', prompt, size, image_format: 'png' })
    }
  ],
  NANO_BANANA
)
