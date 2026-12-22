import { isEmptyObject } from 'es-toolkit/predicate'

import type { NodeChange } from '@kalka/kiwi/fig/codec'
import {
  KALKA_PLUGIN_DATA,
  pluginDataEntry,
  withoutPluginData,
  type PluginDataEntry,
  type Variable,
  type VariableCollection,
  type VariableValue
} from '@kalka/scene-graph'

import { readNodeChangePluginData } from '../plugin-data'

/**
 * What Figma has no fields for, kept as plugin data: a number's unit and the CSS expressions it
 * was written as, and what in a page's CSS turns a collection's modes on.
 */
const { token, modeConditions, modeAttribute } = KALKA_PLUGIN_DATA

/** The ID a file gives a mode of the document. */
type ModeKey = (modeId: string) => string

/** The plugin data a variable or a collection has besides these, which every save writes anew. */
export function withoutTokenPluginData(entries: PluginDataEntry[]): PluginDataEntry[] {
  return withoutPluginData(entries, [token, modeConditions, modeAttribute])
}

/**
 * A variable's unit and expressions. An expression is dropped once its mode holds another number
 * than the one it stood for, as when the value was changed in Figma. Files hold numbers with
 * half the digits, so both are compared at that precision.
 */
export function readVariableToken(
  nc: NodeChange,
  valuesByMode: Record<string, VariableValue>
): Pick<Variable, 'unit' | 'expressions'> {
  const { unit, expressions = {} } = readNodeChangePluginData(nc, token) ?? {}
  const current = Object.entries(expressions).filter(([mode, { resolved }]) => {
    const value = valuesByMode[mode] as VariableValue | undefined
    return typeof value === 'number' && Math.fround(value) === Math.fround(resolved)
  })
  return { unit, expressions: current.length > 0 ? Object.fromEntries(current) : undefined }
}

export function tokenPluginData(
  { unit, expressions = {} }: Variable,
  modeKey: ModeKey
): PluginDataEntry | undefined {
  if (!unit && isEmptyObject(expressions)) return undefined
  const byMode = Object.entries(expressions).map(([mode, saved]) => [modeKey(mode), saved] as const)
  return pluginDataEntry(token, {
    unit,
    expressions: byMode.length > 0 ? Object.fromEntries(byMode) : undefined
  })
}

export function readModeConditions(nc: NodeChange): Record<string, string> {
  return readNodeChangePluginData(nc, modeConditions) ?? {}
}

export function modeConditionsPluginData(
  { modes }: VariableCollection,
  modeKey: ModeKey
): PluginDataEntry | undefined {
  const conditions = Object.fromEntries(
    modes.flatMap(({ modeId, condition }) => (condition ? [[modeKey(modeId), condition]] : []))
  )
  return isEmptyObject(conditions) ? undefined : pluginDataEntry(modeConditions, conditions)
}

export function readModeAttribute(nc: NodeChange): string | undefined {
  return readNodeChangePluginData(nc, modeAttribute)
}

export function modeAttributePluginData({
  modeAttribute: attribute
}: VariableCollection): PluginDataEntry | undefined {
  return attribute ? pluginDataEntry(modeAttribute, attribute) : undefined
}
