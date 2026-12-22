import { compact } from 'es-toolkit/array'
import { clamp } from 'es-toolkit/math'
import { invert } from 'es-toolkit/object'
import { constantCase } from 'es-toolkit/string'

import type {
  Effect as KiwiEffect,
  VariableAliasData,
  VariableConsumptionEntry
} from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'
import {
  EFFECT_BINDING_PROPERTIES,
  isNumericVariableBindingField,
  PADDINGS,
  type EffectBindingProperty,
  type SceneNode
} from '@kalka/scene-graph'

import { cloneRecord } from '../clone'
import { linearVariableExpression } from './expression'

/** Every field of a layer a variable can set. Layers list their factors in this order. */
const BOUND_FIELDS = [
  'cornerRadius',
  'topLeftRadius',
  'topRightRadius',
  'bottomLeftRadius',
  'bottomRightRadius',
  'strokeWeight',
  'borderTopWeight',
  'borderBottomWeight',
  'borderLeftWeight',
  'borderRightWeight',
  'itemSpacing',
  'paddingLeft',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'counterAxisSpacing',
  'gridRowGap',
  'gridColumnGap',
  'text',
  'visible',
  'opacity',
  'width',
  'height',
  'minWidth',
  'maxWidth',
  'minHeight',
  'maxHeight',
  'x',
  'y',
  'rotation',
  'fontSize',
  'letterSpacing',
  'lineHeight',
  'fontFamily'
]

const CORNERS = ['topLeft', 'topRight', 'bottomLeft', 'bottomRight']

/** The fields records name otherwise than Kalka, and not only by the case, as in `MIN_WIDTH`. */
const RENAMED: Partial<Record<string, string>> = {
  x: 'X_POSITION',
  y: 'Y_POSITION',
  text: 'TEXT_DATA',
  itemSpacing: 'STACK_SPACING',
  counterAxisSpacing: 'STACK_COUNTER_SPACING',
  ...Object.fromEntries(PADDINGS.map((field) => [field, `STACK_${constantCase(field)}`])),
  ...Object.fromEntries(
    CORNERS.map((corner) => [`${corner}Radius`, `RECTANGLE_${constantCase(corner)}_CORNER_RADIUS`])
  )
}

/** The name records give each of those fields. */
export const VARIABLE_BINDING_FIELDS: Record<string, string> = Object.fromEntries(
  BOUND_FIELDS.map((field) => [field, RENAMED[field] ?? constantCase(field)])
)

export const VARIABLE_BINDING_FIELDS_INVERSE: Record<string, string> =
  invert(VARIABLE_BINDING_FIELDS)

const NUMERIC_FIELDS = BOUND_FIELDS.filter(isNumericVariableBindingField)

/** The field of a record's effect that names the variable each part is bound to. */
export const EFFECT_VARIABLE_KEYS = {
  color: 'colorVar',
  radius: 'radiusVar',
  spread: 'spreadVar',
  offsetX: 'xVar',
  offsetY: 'yVar'
} as const satisfies Record<EffectBindingProperty, keyof KiwiEffect>

/** Each part of a record's effect with what binds it, if anything does. */
export function effectVariableFields(
  effect: KiwiEffect
): Array<[EffectBindingProperty, VariableAliasData | undefined]> {
  return EFFECT_BINDING_PROPERTIES.map((part) => [part, effect[EFFECT_VARIABLE_KEYS[part]]])
}

interface ConsumptionMap {
  entries?: VariableConsumptionEntry[]
}

/** A record, or a part of one, that may bind its fields to variables. */
export interface VariableConsumptionSource extends Record<string, unknown> {
  variableConsumptionMap?: ConsumptionMap
  parameterConsumptionMap?: unknown
}

/** Whether an entry names a variable, rather than holding a value or clearing the field. */
export function referencesVariable(dataType: string | undefined): boolean {
  return dataType === 'ALIAS' || dataType === 'EXPRESSION'
}

/**
 * What binds a record's fields, one entry per field. Figma has two maps for them, and an entry
 * of the newer one wins, also when it only clears the field. Entries naming no field come first.
 */
export function variableConsumptionEntries(
  node: VariableConsumptionSource
): VariableConsumptionEntry[] {
  const older = node.variableConsumptionMap?.entries ?? []
  const newer = (node.parameterConsumptionMap as ConsumptionMap | undefined)?.entries ?? []
  if (older.length + newer.length === 0) return []
  const unnamed: VariableConsumptionEntry[] = []
  const byField = new Map<string, VariableConsumptionEntry>()
  for (const entry of older.concat(newer)) {
    if (entry.variableField) byField.set(entry.variableField, entry)
    else unnamed.push(entry)
  }
  return unnamed.concat(...byField.values())
}

/** The map of a record changed by `patch`, in Figma's newer field; nothing if it binds nothing. */
export function mergeVariableConsumptionMaps(
  base: VariableConsumptionSource,
  patch: VariableConsumptionSource
): Record<string, unknown> {
  const changes = variableConsumptionEntries(patch)
  if (changes.length === 0) return {}
  // An entry naming no field takes no other's place, so it stands for itself.
  const merged = new Map(
    [...variableConsumptionEntries(base), ...changes].map((entry) => [
      entry.variableField || entry,
      entry
    ])
  )
  return { parameterConsumptionMap: { entries: [...merged.values()].map(cloneRecord) } }
}

/** A variable holds an opacity in percent, and a layer as a fraction of 1. */
const PERCENT = 0.01

/** What a variable's number is multiplied by to set a field, where lengths are scaled. */
export function numericBindingUnit(field: string, distanceScale: number): number {
  if (field === 'opacity') return PERCENT
  return field === 'rotation' ? 1 : distanceScale
}

/** A binding as the layer has it: its field, the variable, and what the number is multiplied by. */
type ResolvedVariableConsumption = Record<'field' | 'variableId', string> & { multiplier: number }

/** The layer's field an entry binds, to what variable, or undefined if it binds none. */
export function resolveVariableConsumptionEntry({
  variableField,
  variableData
}: VariableConsumptionEntry): ResolvedVariableConsumption | undefined {
  const field =
    variableField && (VARIABLE_BINDING_FIELDS_INVERSE[variableField] as string | undefined)
  if (!field) return undefined
  const { multiplier = 1, reference } = linearVariableExpression(variableData) ?? {}
  if (!reference && variableData?.value?.expressionValue)
    throw new Error('Variable expression must contain one alias')
  if (!reference?.guid) return undefined
  return { field, variableId: guidToString(reference.guid), multiplier }
}

/** The factors a record itself puts on the variables of its numeric fields. */
export function sourceVariableBindingScales(
  source: VariableConsumptionSource
): Record<string, number> {
  const bindings = compact(variableConsumptionEntries(source).map(resolveVariableConsumptionEntry))
  return Object.fromEntries(
    bindings
      .filter(({ field }) => isNumericVariableBindingField(field))
      .map(({ field, multiplier }) => [field, multiplier * numericBindingUnit(field, 1)])
  )
}

/**
 * The factors of every numeric field under a scale, for variables set there later. Without a
 * scale there are none, as each field then has its usual unit; under one, a factor of 1 is left out.
 */
export function numericVariableAssignmentScales(layoutScale = 1): Record<string, number> {
  if (layoutScale === 1) return {}
  const units = NUMERIC_FIELDS.map(
    (field) => [field, numericBindingUnit(field, layoutScale)] as const
  )
  return Object.fromEntries(units.filter(([, unit]) => unit !== 1))
}

/** The factors of a layer's bound numeric fields: those its record declares, or else their unit. */
export function numericVariableBindingScales(
  bindings: Record<string, string>,
  layoutScale: number,
  declarationScales: Partial<Record<string, number>> = {}
): Record<string, number> {
  const fields = Object.keys(bindings).filter(isNumericVariableBindingField)
  return Object.fromEntries(
    fields.map((field) => [
      field,
      declarationScales[field] ?? numericBindingUnit(field, layoutScale)
    ])
  )
}

/** The change a variable's number makes to a layer, or undefined for a field that takes none. */
export function resolvedNumericBindingUpdate(
  field: string,
  value: number
): Partial<SceneNode> | undefined {
  if (field === 'opacity') return { opacity: clamp(value * PERCENT, 0, 1) }
  return isNumericVariableBindingField(field) ? { [field]: value } : undefined
}
