import { computed, reactive, useId } from 'vue'

import type { ColorVision } from '@kalka/core/canvas'

import type { EditorStore } from '@/app/editor/active-store'

/** The ways of seeing colors that the canvas imitates, the most common first. */
export const COLOR_VISIONS: readonly ColorVision[] = [
  'deuteranopia',
  'protanopia',
  'tritanopia',
  'achromatopsia'
]

/**
 * What becomes of red, green and blue light for someone without one kind of cone, as Machado,
 * Oliveira and Fernandes worked it out in 2009; browsers' own tools use the same. The numbers
 * are for linear light, which is what SVG filters compute in.
 */
const MIXES: Record<ColorVision, [red: number[], green: number[], blue: number[]]> = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998]
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881]
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039]
  ],
  // How bright each light is, which is all that is left without color.
  achromatopsia: [
    [0.2126, 0.7152, 0.0722],
    [0.2126, 0.7152, 0.0722],
    [0.2126, 0.7152, 0.0722]
  ]
}

/** The values of the `feColorMatrix` that shows colors that way. */
export const colorVisionMatrix = (vision: ColorVision): string =>
  [...MIXES[vision].map((mix) => [...mix, 0, 0]), [0, 0, 0, 1, 0]]
    .map((row) => row.join(' '))
    .join(' ')

/** The filter that a canvas needs for the colors its document is shown in, and what uses it. */
export function useColorVision({ state }: Pick<EditorStore, 'state'>) {
  const id = useId()
  const matrix = computed(() => state.colorVision && colorVisionMatrix(state.colorVision))
  return reactive({
    filter: computed(() => ({ id, matrix: matrix.value ?? undefined })),
    style: computed(() => (matrix.value ? { filter: `url(#${id})` } : undefined))
  })
}
