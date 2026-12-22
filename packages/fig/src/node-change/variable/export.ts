import { effectiveFigmaRawNodeFields } from '#fig/source-metadata'

import type {
  Effect as KiwiEffect,
  GUID,
  VariableConsumptionEntry,
  VariableDataEntry
} from '@kalka/kiwi/fig/codec'
import { stringToGuid } from '@kalka/kiwi/fig/guid'
import {
  EFFECT_BINDING_PROPERTIES,
  effectBindingField,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import {
  EFFECT_VARIABLE_KEYS,
  numericBindingUnit,
  referencesVariable,
  VARIABLE_BINDING_FIELDS,
  VARIABLE_BINDING_FIELDS_INVERSE,
  variableConsumptionEntries
} from './bindings'

/** The GUIDs a file gives the document's variables. */
type VariableGuids = ReadonlyMap<string, GUID>

/**
 * How a record names a variable it uses, as Figma writes it: a library variable by its key,
 * even where the file holds a copy of it, and a local one by its record.
 */
export function variableAlias(
  graph: SceneGraph,
  variableId: string,
  guids?: VariableGuids
): { guid: GUID } | { assetRef: { key: string; version?: string } } {
  const { key, version } = graph.variables.get(variableId) ?? {}
  if (!key) return { guid: guids?.get(variableId) ?? stringToGuid(variableId) }
  return { assetRef: version ? { key, version } : { key } }
}

/** What a field bound to a variable holds, or undefined when the document has no such variable. */
function aliasOf(graph: SceneGraph, variableId: string, guids?: VariableGuids) {
  const variable = graph.variables.get(variableId)
  return (
    variable && {
      dataType: 'ALIAS',
      resolvedDataType: variable.type,
      value: { alias: variableAlias(graph, variableId, guids) }
    }
  )
}

function expression(
  expressionFunction: string,
  resolvedDataType: string,
  ...expressionArguments: VariableDataEntry[]
): VariableDataEntry {
  return {
    dataType: 'EXPRESSION',
    resolvedDataType,
    value: { expressionValue: { expressionFunction, expressionArguments } }
  }
}

/** The factor from a variable's value to the field it sets, and whether to spell out a factor of 1. */
interface BindingScale {
  factor: number
  always?: boolean
}

/**
 * The entry binding one of a layer's fields, or clearing the binding it had when there is no
 * variable any more. Undefined for a field Figma does not bind.
 */
function bindingEntry(
  graph: SceneGraph,
  field: string,
  variableId: string | undefined,
  scale: BindingScale,
  guids?: VariableGuids
): VariableConsumptionEntry | undefined {
  const variableField = VARIABLE_BINDING_FIELDS[field] as string | undefined
  if (!variableField) return undefined
  if (!variableId) return { variableField }
  const alias = aliasOf(graph, variableId, guids)
  if (!alias) throw new Error(`Missing bound variable ${variableId}`)
  const { factor, always = false } = scale
  if (!Number.isFinite(factor)) throw new Error('Non-finite variable binding multiplier')

  let variableData: VariableDataEntry = alias
  // Figma's own files test the variable that shows a layer for being true, and turn a number
  // or a boolean shown as text into its characters.
  if (field === 'visible') variableData = expression('IS_TRUTHY', 'BOOLEAN', alias)
  else if (field === 'text') {
    if (alias.resolvedDataType !== 'STRING') variableData = expression('STRINGIFY', 'STRING', alias)
  } else if (alias.resolvedDataType === 'FLOAT' && (always || factor !== 1)) {
    const constant = { dataType: 'FLOAT', resolvedDataType: 'FLOAT', value: { floatValue: factor } }
    variableData = expression('MULTIPLY', 'FLOAT', constant, alias)
  }
  return { variableField, variableData }
}

/** The entries of a layer's own record: its bindings, and those of its file it no longer has. */
export function exportedVariableConsumptionEntries(
  node: SceneNode,
  graph: SceneGraph,
  guids?: VariableGuids
): VariableConsumptionEntry[] {
  const { boundVariables, variableBindingScales } = node
  const fields = new Set(Object.keys(boundVariables))
  for (const saved of variableConsumptionEntries(effectiveFigmaRawNodeFields(node))) {
    if (!saved.variableField || !referencesVariable(saved.variableData?.dataType)) continue
    const field = VARIABLE_BINDING_FIELDS_INVERSE[saved.variableField] as string | undefined
    if (field) fields.add(field)
  }
  // A scaled instance's bindings say so even where the scale leaves a value as it is.
  const always = node.type === 'INSTANCE' && node.componentScale !== 1
  return [...fields].flatMap((field) => {
    const factor = (variableBindingScales[field] ?? 1) / numericBindingUnit(field, 1)
    return bindingEntry(graph, field, boundVariables[field], { factor, always }, guids) ?? []
  })
}

/** The entry an instance's override binds one of its layers' fields with, in the owner's units. */
export function overrideVariableBindingEntry(
  field: string,
  target: SceneNode,
  owner: SceneNode,
  graph: SceneGraph,
  guids?: VariableGuids
): VariableConsumptionEntry | undefined {
  const scale = target.variableBindingScales[field]
  const factor = scale === undefined ? 1 : scale / numericBindingUnit(field, owner.componentScale)
  return bindingEntry(graph, field, target.boundVariables[field], { factor }, guids)
}

/**
 * A `.fig` effect with the variables the layer binds its parts to, as Figma writes a bound shadow:
 * an alias in `colorVar`, `radiusVar`, `spreadVar`, `xVar` or `yVar`.
 */
export function effectWithVariableBindings(
  graph: SceneGraph,
  node: SceneNode,
  index: number,
  effect: KiwiEffect,
  guids?: VariableGuids
): KiwiEffect {
  const bound = { ...effect }
  for (const property of EFFECT_BINDING_PROPERTIES) {
    const variableId = node.boundVariables[effectBindingField(index, property)]
    const alias = variableId ? aliasOf(graph, variableId, guids) : undefined
    if (alias) bound[EFFECT_VARIABLE_KEYS[property]] = alias
  }
  return bound
}
