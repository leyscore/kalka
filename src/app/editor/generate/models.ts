import { useLocalStorage } from '@vueuse/core'
import { computed, type ComputedRef, type WritableComputedRef } from 'vue'

import type { DrawingServiceID } from '@/app/editor/drawing-services/services'

import type { ImageShape } from './shapes'

/** What a drawing starts from, as data URLs. */
export interface DrawingSources {
  images: readonly string[]
  /** As large as the first image, which it lets change only where it is white. */
  mask?: string
}

/** How a model is asked to start from images. */
interface FromImages {
  endpoint: string
  ask: (prompt: string, shape: ImageShape, sources: DrawingSources) => object
}

/** One service that runs a model. */
export interface ModelOffer {
  service: DrawingServiceID
  /** What a drawing costs in US dollars, about: some bill by the length of the answer. */
  price: number
  endpoint: string
  /** What the service is sent for a request. An SVG takes the shape that suits what it draws. */
  ask: (prompt: string, shape: ImageShape) => object
  /** What OpenRouter calls the model, on its own offers: Kalka credits can pay for those too. */
  openRouterID?: string
  /** Absent where the model draws from words alone. */
  fromImages?: FromImages
}

/** A model that draws from words. */
export interface GenerativeModel {
  /** Saved as the person's choice. */
  id: string
  name: string
  /** What it is best at, as a key of the messages. */
  strength:
    | 'modelFinest'
    | 'svgModelBalanced'
    | 'svgModelFlat'
    | 'svgModelRich'
    | 'svgModelLogo'
    | 'imageModelVersatile'
    | 'imageModelText'
    | 'imageModelStyle'
    | 'imageModelDraft'
    | 'imageModelInstant'
  /** Who runs it. The first is suggested until the person has a key for another. */
  offers: readonly ModelOffer[]
  /** Drawn by the person's own ChatGPT plan instead, which no service bills. */
  withChatGPT?: true
}

export const startsFromImages = ({ offers, withChatGPT }: GenerativeModel): boolean =>
  withChatGPT === true || offers.some(({ fromImages }) => fromImages)

/** The models that make one kind of thing, and the one the person chose among them. */
export interface ModelChoice {
  models: readonly GenerativeModel[]
  model: ComputedRef<GenerativeModel>
  id: WritableComputedRef<string>
}

/** The model the person chose, or the first that can start from images when theirs cannot. */
export function modelFromImages({ models, model }: ModelChoice): GenerativeModel {
  if (startsFromImages(model.value)) return model.value
  return models.find(startsFromImages) ?? model.value
}

/** `usual` is chosen until the person picks another, or when the saved one no longer exists. */
export function modelChoice(
  storageKey: string,
  models: readonly GenerativeModel[],
  usual: GenerativeModel
): ModelChoice {
  const remembered = useLocalStorage(storageKey, usual.id)
  const model = computed(() => models.find(({ id }) => id === remembered.value) ?? usual)
  return {
    models,
    model,
    id: computed({ get: () => model.value.id, set: (id) => (remembered.value = id) })
  }
}
