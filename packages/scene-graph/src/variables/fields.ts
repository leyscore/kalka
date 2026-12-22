import { BORDER_WEIGHTS, CORNER_RADII, GAPS, GRID_GAPS, PADDINGS } from '../fields/families'
import { SIZE_CONSTRAINT_FIELDS, SIZE_FIELDS } from '../fields/geometry'
import type { SceneNode } from '../types'

/** What a layer measures in pixels that a variable can set, but for its place. */
export const LENGTH_FIELDS = [
  ...SIZE_FIELDS,
  ...SIZE_CONSTRAINT_FIELDS,
  ...PADDINGS,
  ...GAPS,
  ...GRID_GAPS,
  'cornerRadius',
  ...CORNER_RADII,
  'strokeWeight',
  ...BORDER_WEIGHTS,
  'fontSize',
  'lineHeight',
  'letterSpacing'
] as const satisfies readonly (keyof SceneNode)[]

const NUMERIC_FIELDS: ReadonlySet<string> = new Set([
  ...LENGTH_FIELDS,
  'x',
  'y',
  'rotation',
  'opacity'
])

/** Whether a number variable can set the field. */
export function isNumericVariableBindingField(name: string): boolean {
  return NUMERIC_FIELDS.has(name)
}

/** Text content and font family are the string-valued bindings a node accepts. */
export const STRING_BINDING_FIELDS: ReadonlySet<string> = new Set(['text', 'fontFamily'])

/** Visibility is the only boolean-valued binding a node accepts. */
export const BOOLEAN_BINDING_FIELDS: ReadonlySet<string> = new Set(['visible'])

/** The parts of an effect a variable can be bound to, as Figma's `setBoundVariableForEffect`. */
export const EFFECT_BINDING_PROPERTIES = [
  'color',
  'radius',
  'spread',
  'offsetX',
  'offsetY'
] as const

export type EffectBindingProperty = (typeof EFFECT_BINDING_PROPERTIES)[number]

const EFFECT_BINDING = /^effects\/(\d+)\/(color|radius|spread|offsetX|offsetY)$/

/** The binding field of an effect's part, such as `effects/0/radius`. */
export function effectBindingField(index: number, property: EffectBindingProperty): string {
  return `effects/${index}/${property}`
}

/** The effect and part a binding field names, or null when it names no effect. */
export function parseEffectBindingField(
  field: string
): { index: number; property: EffectBindingProperty } | null {
  const match = EFFECT_BINDING.exec(field)
  if (!match) return null
  const property = EFFECT_BINDING_PROPERTIES.find((name) => name === match[2])
  return property ? { index: Number(match[1]), property } : null
}
