import { stringToGuid } from '@kalka/kiwi/fig/guid'
import {
  layersUsingVariables,
  ownsSlotContent,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import { siblingOrderKeys } from '@kalka/scene-graph/order-keys'
import type { GUID } from '@kalka/scene-graph/primitives'

import type { ArchiveChangeSummary } from '#core/kiwi/fig/session/archive-changes'

/** An edit this way of saving cannot write, so the file is written whole instead. */
export class UnpatchableChangeError extends Error {
  override name = 'UnpatchableChangeError'
}

/** The records to replace in an archive, and to remove from it. */
export interface PatchPlan {
  /** Pages, and layers outside instances, whose records are written. */
  layers: ReadonlySet<string>
  /** Where those layers sit among their siblings. */
  orderKeys: ReadonlyMap<string, string>
  removed: GUID[]
  replaceVariables: boolean
}

/** A layer, then each layer around it, out to its page. */
function* withAncestors(graph: SceneGraph, id: string): Generator<SceneNode> {
  let node = graph.getNode(id)
  while (node) {
    yield node
    if (node.type === 'CANVAS') return
    node = node.parentId ? graph.getNode(node.parentId) : undefined
  }
}

/** The component a layer is part of, itself included. */
export function enclosingComponent(graph: SceneGraph, id: string): SceneNode | undefined {
  for (const node of withAncestors(graph, id)) if (node.type === 'COMPONENT') return node
  return undefined
}

/**
 * The layer whose record tells of a layer. An instance tells of everything in it, as overrides,
 * so that is the outermost instance around the layer, and the layer itself outside of them.
 * Undefined for a layer on no page.
 */
function recordHolder(graph: SceneGraph, id: string): string | undefined {
  let holder: SceneNode | undefined
  for (const node of withAncestors(graph, id)) {
    // Slot content has records of its own on the hidden page, which patches do not place.
    if (ownsSlotContent(graph, node)) throw new UnpatchableChangeError()
    if (!holder || node.type === 'INSTANCE') holder = node
    if (node.type === 'CANVAS') return holder.id
  }
  return undefined
}

/** Works out what an edit changes in the records, which reaches past the layers it touched. */
class PatchPlanner {
  readonly layers = new Set<string>()
  readonly orderKeys = new Map<string, string>()

  constructor(private readonly graph: SceneGraph) {}

  include(id: string): void {
    const holder = recordHolder(this.graph, id)
    if (holder) this.layers.add(holder)
  }

  /** An instance's record repeats what its component looks like, through nested components too. */
  includeInstances(): void {
    const components = new Set<string>()
    // Layers added on the way are visited in turn, so their own components are followed.
    for (const id of this.layers) {
      const component = enclosingComponent(this.graph, id)
      if (!component || components.has(component.id)) continue
      components.add(component.id)
      for (const instance of this.graph.instanceIndex.get(component.id) ?? [])
        this.include(instance)
    }
  }

  /**
   * Records repeat the values of the variables their layers use, which Figma draws until it looks
   * the variables up, and a layer showing a mode of its own names that mode.
   */
  includeVariableUsers({ changedVariables, collectionsChanged }: ArchiveChangeSummary): void {
    for (const user of layersUsingVariables(this.graph, changedVariables)) this.include(user.id)
    if (!collectionsChanged) return
    for (const node of this.graph.nodesSetting('variableModes'))
      if (Object.keys(node.variableModes).length > 0) this.include(node.id)
  }

  /**
   * Layers keep the place among their siblings the archive gives them. One whose place no longer
   * fits their order gets another, and with it a record.
   */
  placeLayers(): void {
    const parents = new Set<string>()
    for (const node of this.nodes())
      if (node.parentId && node.type !== 'CANVAS' && !node.sharedStyleType)
        parents.add(node.parentId)
    for (const parent of parents) {
      const layers = this.graph.getChildren(parent).filter((child) => !child.sharedStyleType)
      const keys = siblingOrderKeys(layers.map((layer) => layer.source.orderKey))
      for (const [index, { id, source }] of layers.entries()) {
        this.orderKeys.set(id, keys[index])
        if (source.orderKey !== keys[index]) this.layers.add(id)
      }
    }
  }

  /** Styles are records of the hidden page wherever the document has them; new ones go last. */
  placeStyles(): void {
    const added: SceneNode[] = []
    for (const node of this.nodes()) {
      if (!node.sharedStyleType) continue
      if (node.source.orderKey) this.orderKeys.set(node.id, node.source.orderKey)
      else added.push(node)
    }
    if (added.length === 0) return
    const isNew = new Set(added.map((style) => style.id))
    const hidden = this.graph.getPages(true).find((page) => page.internalOnly)
    const others = hidden ? this.graph.getChildren(hidden.id) : []
    const ordered = [...others.filter((child) => !isNew.has(child.id)), ...added]
    const keys = siblingOrderKeys(ordered.map((node) => node.source.orderKey))
    for (const [index, { id }] of ordered.entries())
      if (isNew.has(id)) this.orderKeys.set(id, keys[index])
  }

  private nodes(): SceneNode[] {
    return [...this.layers].flatMap((id) => this.graph.getNode(id) ?? [])
  }
}

/** Plans the patch; `archived` is the layer each of the archive's records became, by GUID. */
export function planPatch(
  graph: SceneGraph,
  changes: ArchiveChangeSummary,
  archived: ReadonlyMap<string, string>
): PatchPlan {
  const planner = new PatchPlanner(graph)
  for (const id of changes.touched) planner.include(id)
  planner.includeInstances()
  const replaceVariables = changes.collectionsChanged || changes.changedVariables.size > 0
  if (replaceVariables) planner.includeVariableUsers(changes)
  planner.placeLayers()
  planner.placeStyles()
  const removed = [...archived].flatMap(([guid, id]) =>
    graph.hasNode(id) ? [] : [stringToGuid(guid)]
  )
  return { layers: planner.layers, orderKeys: planner.orderKeys, removed, replaceVariables }
}
