import { IS_TAURI } from '@kalka/core/constants'

import { modelChoice, type GenerativeModel, type ModelOffer } from './models'
import { throughOpenRouter } from './openrouter'
import { pixelsOf, type ImageShape } from './shapes'

const inShape = (shape: ImageShape) => ({ aspect_ratio: shape })
const inPixels = (shape: ImageShape) => ({ image_size: pixelsOf(shape) })

function throughFal(
  model: string,
  price: number,
  size: (shape: ImageShape) => object = inPixels
): ModelOffer {
  return {
    service: 'fal',
    price,
    endpoint: `https://fal.run/${model}`,
    ask: (prompt, shape) => ({ prompt, ...size(shape), output_format: 'png' })
  }
}

function throughRecraft(model: string, price: number): ModelOffer {
  return {
    service: 'recraft',
    price,
    endpoint: 'https://external.api.recraft.ai/v1/images/generations',
    ask: (prompt, size) => ({ model, prompt, size, image_format: 'png' })
  }
}

const NANO_BANANA: GenerativeModel = {
  id: 'nano-banana-3',
  name: 'Nano Banana 3',
  strength: 'imageModelVersatile',
  offers: [
    throughOpenRouter('google/gemini-nano-banana-3', 0.05, inShape),
    throughFal('google/nano-banana-3', 0.05, inShape)
  ]
}

/** The person's ChatGPT plan, asked through the Codex of this computer: only the desktop app can. */
export const CHATGPT: GenerativeModel = {
  id: 'chatgpt',
  name: 'ChatGPT',
  strength: 'imageModelVersatile',
  offers: [],
  withChatGPT: true
}

/** Prices are the services' own of December 2026, for the sizes asked here. */
export const imageModels = modelChoice(
  'kalka:generate-image:model',
  [
    NANO_BANANA,
    ...(IS_TAURI ? [CHATGPT] : []),
    {
      id: 'gpt-image-2.6-sunburst',
      name: 'GPT Image 2.6 Sunburst',
      strength: 'modelFinest',
      offers: [
        throughOpenRouter('openai/gpt-image-2.6-sunburst', 0.05, inShape),
        throughFal('openai/gpt-image-2.6/sunburst/text-to-image', 0.05)
      ]
    },
    {
      id: 'seedream-5.5',
      name: 'Seedream 5.5',
      strength: 'imageModelText',
      offers: [
        // It would draw in 2K unless told, for more.
        throughOpenRouter('bytedance-seed/seedream-5-5', 0.02, (shape) => ({
          ...inShape(shape),
          resolution: '1K'
        })),
        throughFal('bytedance/seedream/v5.5/text-to-image', 0.03)
      ]
    },
    {
      id: 'flux-3-klein',
      name: 'FLUX.3 Klein',
      strength: 'imageModelDraft',
      offers: [
        throughOpenRouter('black-forest-labs/flux-3-image-klein', 0.01, inShape),
        throughFal('blackforestlabs/flux-3/klein/text-to-image', 0.01)
      ]
    },
    {
      id: 'recraft-v4.1',
      name: 'Recraft V4.1',
      strength: 'imageModelStyle',
      offers: [
        throughOpenRouter('recraft/recraft-v4.1', 0.035, inShape),
        throughRecraft('recraftv4_1', 0.035)
      ]
    },
    {
      id: 'recraft-v4.1-flash-v2',
      name: 'Recraft V4.1 Flash V2',
      strength: 'imageModelInstant',
      offers: [
        throughOpenRouter('recraft/recraft-v4.1-flash-v2', 0.007, inShape),
        throughRecraft('recraftv4_1_flash_v2', 0.007)
      ]
    }
  ],
  NANO_BANANA
)
