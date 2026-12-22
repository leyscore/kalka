import type { Vector } from '@kalka/scene-graph'

export function scaleVector({ x, y }: Vector, factor: number): Vector {
  return { x: x * factor, y: y * factor }
}

/** Those of a value's fields that are numbers, multiplied. */
export function scaledNumbers<T extends object>(
  value: T,
  fields: readonly (keyof T)[],
  factor: number
): Partial<T> {
  const scaled: Partial<T> = {}
  for (const field of fields) {
    const length = value[field]
    if (typeof length === 'number') Object.assign(scaled, { [field]: length * factor })
  }
  return scaled
}
