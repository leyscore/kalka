import type { SceneNode } from '../types'

export const SIZE_FIELDS = ['width', 'height'] as const satisfies readonly (keyof SceneNode)[]

const POSITION_FIELDS = ['x', 'y'] as const
const FLIP_FIELDS = ['flipX', 'flipY'] as const
/** Where a layer is and which way it is turned, whatever its size. */
export const TRANSFORM_FIELDS = [...POSITION_FIELDS, 'rotation', ...FLIP_FIELDS] as const

/** Size limits a layer keeps however it is resized. */
export const SIZE_CONSTRAINT_FIELDS = (['Width', 'Height'] as const).flatMap(
  (extent) => [`min${extent}`, `max${extent}`] as const
)
