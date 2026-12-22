import { sortBy } from 'es-toolkit/array'
import { attempt } from 'es-toolkit/util'

import type { NodeChange, VariableDataEntry } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'
import type {
  SceneGraph,
  Variable,
  VariableCollection,
  VariableType,
  VariableValue
} from '@kalka/scene-graph'

import { extractPluginData } from '../node-change/plugin-data'
import { readVariableMetadata } from '../node-change/variable/metadata'
import {
  readModeAttribute,
  readModeConditions,
  readVariableToken,
  withoutTokenPluginData
} from '../node-change/variable/token'
import {
  mapUnsupportedExpressionReferences,
  unsupportedExpressionData
} from '../node-change/variable/unsupported'
import { createResourceResolver } from './resource-reference'

type Resolve = ReturnType<typeof createResourceResolver>

/** Where a file keeps a value of each type Kalka has. */
const VALUE_FIELDS = {
  COLOR: 'colorValue',
  BOOLEAN: 'boolValue',
  STRING: 'textValue',
  FLOAT: 'floatValue'
} as const satisfies Record<VariableType, string>

function isVariableType(type: string | undefined): type is VariableType {
  return type !== undefined && Object.hasOwn(VALUE_FIELDS, type)
}

/**
 * An expression Figma computes and Kalka does not, such as `VAR_MODE_LOOKUP`, kept to be written
 * back. The variable has no value here, so layers show the one the file saved for them.
 */
function keptExpression(data: VariableDataEntry, resolve: Resolve): VariableValue {
  const kept = unsupportedExpressionData(data)
  const references: (string | null)[] = []
  const modes: string[] = []
  mapUnsupportedExpressionReferences(
    kept,
    (reference) => {
      references.push(resolve(reference) ?? null)
      return undefined
    },
    (mode) => {
      modes.push(guidToString(mode))
      return mode
    }
  )
  const name = kept.value?.expressionValue?.expressionFunction ?? ''
  return { expression: 'UNSUPPORTED', function: name, value: { ...kept }, references, modes }
}

function valueOf(data: VariableDataEntry, resolve: Resolve): VariableValue {
  const { value, dataType, resolvedDataType } = data
  if (!value) throw new Error('Missing variable value')
  if (dataType === 'EXPRESSION') return keptExpression(data, resolve)
  const type = dataType ?? resolvedDataType
  if (type === 'ALIAS') {
    const aliasId = resolve(value.alias)
    if (!aliasId) throw new Error('Unresolved variable alias')
    return { aliasId }
  }
  const saved = isVariableType(type) ? value[VALUE_FIELDS[type]] : undefined
  if (saved === undefined) throw new Error(`Unsupported variable value ${type}`)
  return structuredClone(saved)
}

/** A variable's value in each mode of its collection that it has one for. */
function valuesByMode(
  record: NodeChange,
  { modes }: VariableCollection,
  resolve: Resolve
): Record<string, VariableValue> {
  const saved = record.variableDataValues?.entries ?? []
  if (saved.length === 0) throw new Error('Missing mode values')
  const values = saved.map(({ modeID, variableData }): [string, VariableValue] => {
    const id = guidToString(modeID)
    if (!modes.some(({ modeId }) => modeId === id)) throw new Error('Unknown mode')
    return [id, valueOf(variableData, resolve)]
  })
  return Object.fromEntries(values)
}

const textOf = (value: unknown) => (typeof value === 'string' ? value : undefined)

/** A collection, its modes in the order Figma lists them, whose first is the default. */
function collectionOf(record: NodeChange): VariableCollection {
  // Modes from before Figma gave them positions are listed last, in the order they were saved.
  const [first, ...others] = sortBy(record.variableSetModes ?? [], [
    ({ sortPosition }) => !sortPosition,
    ({ sortPosition }) => sortPosition ?? ''
  ]) as [SavedMode?, ...SavedMode[]]
  if (!record.guid || !first) throw new Error('missing collection identity or modes')
  const conditions = readModeConditions(record)
  const pluginData = withoutTokenPluginData(extractPluginData(record))
  return {
    id: guidToString(record.guid),
    name: record.name ?? 'Variables',
    modes: [first, ...others].map(({ id, name, sortPosition }) => {
      const modeId = guidToString(id)
      const mode = { modeId, name, condition: conditions[modeId] }
      return sortPosition ? { ...mode, sortPosition } : mode
    }),
    defaultModeId: guidToString(first.id),
    variableIds: [],
    modeAttribute: readModeAttribute(record),
    pluginData: pluginData.length > 0 ? pluginData : undefined,
    key: textOf(record.key),
    version: textOf(record.version)
  }
}

type SavedMode = NonNullable<NodeChange['variableSetModes']>[number]

function variableOf(graph: SceneGraph, record: NodeChange, resolve: Resolve): Variable {
  const { guid, variableSetID, parentIndex, variableResolvedType: type } = record
  // Older files keep variables in their collection, as pages keep layers.
  const collectionId = variableSetID
    ? resolve(variableSetID)
    : parentIndex && guidToString(parentIndex.guid)
  const collection = graph.variableCollections.get(collectionId ?? '')
  if (!guid || !collection || !isVariableType(type))
    throw new Error('unresolved collection, identity or type')
  const values = valuesByMode(record, collection, resolve)
  return {
    id: guidToString(guid),
    name: record.name ?? 'Variable',
    type,
    collectionId: collection.id,
    valuesByMode: values,
    ...readVariableMetadata(record),
    ...readVariableToken(record, values)
  }
}

/**
 * Adds a file's variables and their collections to a document. One Kalka cannot read whole is
 * reported and left out, with no value made up for it; without `onUnsupported` it is an error.
 */
export function materializeVariableResources(
  graph: SceneGraph,
  resources: readonly NodeChange[],
  onUnsupported?: (resource: NodeChange) => void
): void {
  const read = <T>(record: NodeChange, reader: () => T): T | null => {
    const [error, value] = attempt<T, Error>(reader)
    if (!error) return value
    if (!onUnsupported)
      throw new Error(`Unsupported document resource ${record.type}: ${error.message}`)
    onUnsupported(structuredClone(record))
    return null
  }
  const ofType = (type: string) => resources.filter((record) => record.type === type)

  for (const record of ofType('VARIABLE_SET')) {
    const collection = read(record, () => collectionOf(record))
    if (collection) graph.addCollection(collection)
  }
  const resolve = createResourceResolver(resources)
  for (const record of ofType('VARIABLE')) {
    const variable = read(record, () => variableOf(graph, record, resolve))
    if (variable) graph.addVariable(variable)
  }
}
