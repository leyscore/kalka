import { materializeDocument } from '@kalka/fig'
import { symbolOverridesOf } from '@kalka/fig/instance-overrides'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { CapturedFigRecords, readFixture } from './fixtures'

const captured = readFixture('nested-binding-ownership-records.json', CapturedFigRecords)

/** Records captured from Figma, by the part they play. */
const PLACED = '293733:8'
const OUTER_COMPONENT = '1:4'
const INNER_COMPONENT = '1:2'

/** The variable the placed instance binds, of 12, and the one its component binds, of 20. */
export const PLACED_SPACE = '293742:7'
export const COMPONENT_SPACE = '293733:7'

function recordOf(records: NodeChange[], id: string): NodeChange {
  const record = records.find(({ guid }) => guid && guidToString(guid) === id)
  if (!record) throw new Error(`No record ${id}`)
  return record
}

/** The captured records without the binding of the placed instance, which inherits its component's. */
export function inheritedNestedBindingRecords(): NodeChange[] {
  const records = structuredClone(captured.nodeChanges)
  for (const override of symbolOverridesOf(recordOf(records, PLACED)))
    delete override.parameterConsumptionMap
  return records
}

interface Variation {
  /** Whether the placed instance has its component's binding rather than its own. */
  inherits?: boolean
  /** Changes the record of the innermost component before it is read. */
  changeInner?: (record: NodeChange) => void
}

/**
 * An instance placed at half its component's size, and the instance in it, itself at half its
 * own component's: each binding counts in the units of the layer that declares it.
 */
export function openNestedBinding({ inherits = false, changeInner }: Variation = {}) {
  const records = inherits ? inheritedNestedBindingRecords() : structuredClone(captured.nodeChanges)
  changeInner?.(recordOf(records, INNER_COMPONENT))
  const { graph, sources } = materializeDocument(
    records,
    captured.blobs.map((blob) => Uint8Array.fromBase64(blob)),
    { derivedBounds: true }
  )
  const layer = (id: string): SceneNode => {
    const found = graph.getNode(sources.get(id) ?? '')
    if (!found) throw new Error(`No layer for ${id}`)
    return found
  }
  const placed = layer(PLACED)
  const outer = layer(OUTER_COMPONENT)
  return {
    graph,
    placed,
    /** The instance inside the placed one. */
    nested: graph.getChildren(placed.id)[0],
    /** The layer of the component that the nested instance is a copy of. */
    template: graph.getChildren(outer.id)[0],
    innerComponent: layer(INNER_COMPONENT)
  }
}

/** What `set` needs to change a variable where a layer reads it. */
export function modeOf(graph: SceneGraph, layer: SceneNode, variableId: string): string {
  const variable = graph.variables.get(variableId)
  if (!variable) throw new Error(`No variable ${variableId}`)
  return graph.getNodeVariableModeId(layer.id, variable.collectionId)
}
