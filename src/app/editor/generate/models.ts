import { useLocalStorage } from '@vueuse/core'
import { computed, type ComputedRef, type WritableComputedRef } from 'vue'

import type { DrawingServiceID } from '@/app/editor/drawing-services/services'

import type { ImageShape } from './shapes'

/** A model that draws from words. */
export interface GenerativeModel {
  /** Saved as the person's choice. */
  id: string
  name: string
  service: DrawingServiceID
  /** What a drawing costs in US dollars, about: some bill by the length of the answer. */
  price: number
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
  endpoint: string
  /** What the service is sent for a request. An SVG takes the shape that suits what it draws. */
  ask: (prompt: string, shape: ImageShape) => object
}

/** The models that make one kind of thing, and the one the person chose among them. */
export interface ModelChoice {
  models: readonly GenerativeModel[]
  model: ComputedRef<GenerativeModel>
  id: WritableComputedRef<string>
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
