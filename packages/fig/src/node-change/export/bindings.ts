import { guidToString } from '@kalka/kiwi/fig/guid'
import { KALKA_PLUGIN_DATA } from '@kalka/scene-graph'

import { keepPluginData } from '../plugin-export'
import { mergeVariableConsumptionMaps, variableConsumptionEntries } from '../variable/bindings'
import { exportedVariableConsumptionEntries } from '../variable/export'
import type { LayerDraft } from './draft'

/**
 * The variables a layer's fields are bound to. Figma has two places for them, and its newer one
 * also holds the component properties the layer follows, which are written first.
 */
export function writeBindings({ session, node, record, saved }: LayerDraft): void {
  const { graph, variableGuids } = session
  const bound = Object.entries(node.boundVariables)
    .filter(([, id]) => graph.variables.has(id))
    .map(([field, id]) => [field, guidToString(session.variableGuid(id))])
  keepPluginData(
    node,
    KALKA_PLUGIN_DATA.boundVariables,
    bound.length > 0 ? Object.fromEntries(bound) : null
  )

  const entries = exportedVariableConsumptionEntries(node, graph, variableGuids)
  if (entries.length === 0) return
  const { parameterConsumptionMap } = record
  const before = [
    ...variableConsumptionEntries(saved),
    ...variableConsumptionEntries({ parameterConsumptionMap })
  ]
  const maps = { variableConsumptionMap: { entries: before } }
  record.variableConsumptionMap = { entries }
  Object.assign(record, mergeVariableConsumptionMaps(maps, { variableConsumptionMap: { entries } }))
}

/** The mode each collection of variables has in a layer. */
export function writeVariableModes({ session, node, record }: LayerDraft): void {
  const entries = Object.entries(node.variableModes).flatMap(([collection, mode]) => {
    const guid = session.collectionGuid(collection)
    const variableModeID = session.modeGuid(mode)
    return guid && variableModeID ? [{ variableSetID: { guid }, variableModeID }] : []
  })
  if (entries.length > 0) record.variableModeBySetMap = { entries }
}
