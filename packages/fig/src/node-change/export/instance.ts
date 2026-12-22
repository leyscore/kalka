import type {
  ComponentPropAssignment,
  DerivedSymbolOverride,
  SymbolData,
  SymbolOverride
} from '#fig/instance-overrides/types'

import type { SceneGraph } from '@kalka/scene-graph'

import { snapshotInstanceGeometry } from '../instance/geometry'
import { instanceClaims, mergeOverrides, type OwnFieldWriters } from './claims'
import type { LayerDraft } from './draft'
import { restore } from './saved'
import { writtenBox } from './shape'
import type { LayerWriter } from './slots'

/** The component an instance shows: an instance of an instance shows the component of that one. */
function shownComponent(graph: SceneGraph, componentId: string): string {
  const followed = new Set<string>()
  let id = componentId
  while (!followed.has(id)) {
    followed.add(id)
    const node = graph.getNode(id)
    if (node?.type !== 'INSTANCE' || !node.componentId) return id
    id = node.componentId
  }
  return componentId
}

/** What an instance shows, and all it changes of it. Its layers have no records of their own. */
export function writeInstance(
  { session, node, record }: LayerDraft,
  ownFields: OwnFieldWriters,
  writeLayer: LayerWriter
): void {
  if (node.type !== 'INSTANCE' || !node.componentId) return
  const { graph } = session
  const { componentScale, source } = node
  const symbolID = session.nodeGuid(shownComponent(graph, node.componentId))
  if (symbolID) {
    if (!Number.isFinite(componentScale) || componentScale <= 0)
      throw new Error('Invalid instance uniform scale')
    const symbolData: SymbolData = { symbolID }
    const overrides = restore(session, source.fig.symbolOverrides) as SymbolOverride[]
    mergeOverrides(overrides, instanceClaims(session, node, ownFields, writeLayer))
    if (overrides.length > 0) symbolData.symbolOverrides = overrides
    if (componentScale !== 1 || source.fig.uniformScaleFactor !== null)
      symbolData.uniformScaleFactor = componentScale
    Object.assign(record, { symbolData })
  }

  const { componentPropAssignments, derivedSymbolDataLayoutVersion } = source.fig
  const isEdited = source.editedFields.includes('componentPropertyAssignments')
  if (componentPropAssignments.length > 0 && !isEdited)
    record.componentPropAssignments = restore(
      session,
      componentPropAssignments
    ) as ComponentPropAssignment[]
  record.derivedSymbolData = snapshotInstanceGeometry(
    graph,
    node,
    (id) => session.overrideGuid(id),
    restore(session, source.fig.derivedSymbolData) as DerivedSymbolOverride[],
    writtenBox
  )
  if (derivedSymbolDataLayoutVersion !== null)
    record.derivedSymbolDataLayoutVersion = derivedSymbolDataLayoutVersion
}
