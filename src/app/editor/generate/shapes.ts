import { useLocalStorage } from '@vueuse/core'
import { computed } from 'vue'

import type { Size } from '@kalka/scene-graph/primitives'

/**
 * The proportions an image can be asked in, with the size asked of the services that want one in
 * pixels: sides in multiples of 16 and about a megapixel, which all of them take.
 */
const SHAPES = {
  '1:1': { width: 1024, height: 1024 },
  '4:3': { width: 1152, height: 864 },
  '3:4': { width: 864, height: 1152 },
  '16:9': { width: 1536, height: 864 },
  '9:16': { width: 864, height: 1536 }
} satisfies Record<string, Size>

export type ImageShape = keyof typeof SHAPES

export const IMAGE_SHAPES: readonly ImageShape[] = ['1:1', '4:3', '3:4', '16:9', '9:16']
const USUAL_SHAPE: ImageShape = '4:3'

export const pixelsOf = (shape: ImageShape): Size => SHAPES[shape]

const remembered = useLocalStorage<string>('kalka:generate-image:shape', USUAL_SHAPE)

export const chosenShape = computed<ImageShape, string>({
  get: () => IMAGE_SHAPES.find((shape) => shape === remembered.value) ?? USUAL_SHAPE,
  set: (shape) => (remembered.value = shape)
})
