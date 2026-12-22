import {
  collectionPluginDataNodeChange,
  mapUnsupportedExpressionReferences,
  safeColor,
  unsupportedExpressionData,
  variableAlias,
  variableMetadataNodeChange
} from '@kalka/fig/node-change'
import type { GUID, NodeChange, VariableDataEntry } from '@kalka/kiwi/fig/codec'
import { guidToString, stringToGuid } from '@kalka/kiwi/fig/guid'
import {
  isUnsupportedVariableValue,
  modesDefaultFirst,
  type SceneGraph,
  type Variable,
  type VariableCollection,
  type VariableValue
} from '@kalka/scene-graph'
import { fractionalPosition, orderKeyBetween } from '@kalka/scene-graph/order-keys'

import type { FigIdentities } from './identities'

/**
 * The records of a document's collections and variables, each collection before its variables,
 * numbered from `firstIndex` among the children of `parent`, the canvas that holds them.
 */
export function variableRecords(
  graph: SceneGraph,
  ids: FigIdentities,
  parent: GUID,
  firstIndex = 0
): NodeChange[] {
  const writer = new VariableWriter(graph, ids)
  const contents = [...graph.variableCollections.values()].flatMap((collection) => [
    writer.collection(collection),
    ...collection.variableIds.flatMap((id) => {
      const variable = graph.variables.get(id)
      return variable ? [writer.variable(variable, id, collection)] : []
    })
  ])
  return contents.map(({ guid, type, ...fields }, index) => ({
    guid,
    parentIndex: { guid: parent, position: fractionalPosition(firstIndex + index) },
    type,
    phase: 'CREATED',
    // Figma gives these to every record, drawn or not.
    strokeAlign: 'CENTER',
    strokeJoin: 'BEVEL',
    ...fields
  }))
}

class VariableWriter {
  constructor(
    private readonly graph: SceneGraph,
    private readonly ids: FigIdentities
  ) {}

  collection(collection: VariableCollection): NodeChange {
    const { name, key, version } = collection
    return {
      guid: this.guid(collection.id),
      type: 'VARIABLE_SET',
      name,
      key,
      version,
      variableSetModes: this.modes(collection),
      pluginData: collectionPluginDataNodeChange(collection, this.modeKey)
    }
  }

  variable(variable: Variable, id: string, { id: setId, ...set }: VariableCollection): NodeChange {
    const { name, key, version, type } = variable
    const entries = Object.entries(variable.valuesByMode).map(([modeId, value]) => ({
      modeID: this.mode(modeId),
      variableData: this.value(value, type)
    }))
    return {
      guid: this.guid(id),
      type: 'VARIABLE',
      name,
      key,
      version,
      // Figma names a library's collection by its key, and a local one by its record.
      variableSetID: set.key
        ? { assetRef: { key: set.key, version: set.version } }
        : { guid: this.guid(setId) },
      variableResolvedType: type,
      variableDataValues: { entries },
      ...variableMetadataNodeChange(variable, this.modeKey)
    }
  }

  private guid(id: string): GUID {
    return this.ids.variables.get(id) ?? stringToGuid(id)
  }

  private mode(id: string): GUID {
    return this.ids.modes.get(id) ?? stringToGuid(id)
  }

  private readonly modeKey = (id: string) => guidToString(this.mode(id))

  /**
   * The default mode comes first, which is how Figma knows it. Modes read from a file stay where
   * it listed them, and those added since follow; without any, they are numbered in order.
   */
  private modes(collection: VariableCollection): NodeChange['variableSetModes'] {
    const modes = modesDefaultFirst(collection)
    const saved = modes.flatMap((mode) => mode.sortPosition ?? [])
    let last = saved.toSorted().at(-1) ?? null
    return modes.map(({ modeId, name, sortPosition }, index) => {
      let position = sortPosition
      if (saved.length === 0) position = fractionalPosition(index)
      else if (!position) position = last = orderKeyBetween(last, null)
      return { id: this.mode(modeId), name, sortPosition: position }
    })
  }

  private value(value: VariableValue, type: Variable['type']): VariableDataEntry {
    if (isUnsupportedVariableValue(value)) return this.expression(value)
    if (typeof value === 'object') {
      if ('aliasId' in value) {
        const alias = variableAlias(this.graph, value.aliasId, this.ids.variables)
        return { value: { alias }, dataType: 'ALIAS', resolvedDataType: type }
      }
      if (type === 'COLOR' && 'r' in value) return literal(type, { colorValue: safeColor(value) })
    }
    switch (type) {
      case 'BOOLEAN':
        return literal(type, { boolValue: Boolean(value) })
      case 'STRING':
        return literal(type, {
          textValue: typeof value === 'string' ? value : JSON.stringify(value)
        })
      default:
        return literal('FLOAT', { floatValue: Number(value) })
    }
  }

  /** An expression Kalka keeps without evaluating it, naming this file's variables and modes. */
  private expression(kept: Extract<VariableValue, { references: unknown }>): VariableDataEntry {
    const data = unsupportedExpressionData(kept.value)
    mapUnsupportedExpressionReferences(
      data,
      (_, index) => {
        const id = kept.references[index]
        if (!id || !this.graph.variables.has(id)) return undefined
        return variableAlias(this.graph, id, this.ids.variables)
      },
      (guid, index) => this.ids.modes.get(kept.modes[index] ?? '') ?? guid
    )
    return data
  }
}

function literal(type: string, value: VariableDataEntry['value']): VariableDataEntry {
  return { value, dataType: type, resolvedDataType: type }
}
