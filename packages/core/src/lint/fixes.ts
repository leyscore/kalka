import { isEqual } from 'es-toolkit/predicate'

import { isNumericVariableBindingField, type SceneGraph, type SceneNode } from '@kalka/scene-graph'
import { colorToHex } from '@kalka/scene-graph/color'

import { replaceWithInstance } from '#core/design-system/components'

import { ownsComponentTree } from './place'
import type { BindVariableFix, LintFix, LintMessage } from './types'

/** What to fix, and on which layer. Results that carry a `fix` fit as they are. */
export type LintFixRequest = Required<Pick<LintMessage, 'nodeId' | 'fix'>>

/**
 * How fixes write to a document. The editor passes actions that can be undone; code without an
 * editor writes to the graph itself with {@link graphFixTarget}.
 */
export interface LintFixTarget {
  readonly graph: SceneGraph
  updateNode(layerId: string, changes: Partial<SceneNode>): void
  bindVariable(layerId: string, path: string, variableId: string): void
  convertToFrame(layerId: string): void
  /** Puts what a layer holds in the given order, which has all of it. */
  reorder(layerId: string, childIds: readonly string[]): void
  /** Deletes layers with what is inside them; none of them is inside another. */
  deleteNodes(layerIds: readonly string[]): void
  /** See `replaceWithInstance`; returns whether the instance took the layer's place. */
  replaceWithInstance(layerId: string, componentId: string): boolean
}

export function reorderChildren(
  graph: SceneGraph,
  layerId: string,
  childIds: readonly string[]
): void {
  for (const [index, id] of childIds.entries()) graph.reorderChild(id, layerId, index)
}

export function graphFixTarget(graph: SceneGraph): LintFixTarget {
  return {
    graph,
    updateNode: graph.updateNode.bind(graph),
    bindVariable: graph.bindVariable.bind(graph),
    convertToFrame: (layerId) => graph.updateNode(layerId, { type: 'FRAME' }),
    reorder: (layerId, childIds) => reorderChildren(graph, layerId, childIds),
    deleteNodes: (layerIds) => layerIds.forEach((layerId) => graph.deleteNode(layerId)),
    replaceWithInstance: (layerId, componentId) =>
      replaceWithInstance(graph, layerId, componentId) !== null
  }
}

/** The fixes of a check that keep the design as it is, so they apply together without review. */
export function safeFixes(messages: readonly LintMessage[]): LintFixRequest[] {
  const requests: LintFixRequest[] = []
  for (const { nodeId, fix } of messages) if (fix) requests.push({ nodeId, fix })
  return requests
}

/** Whether any ancestor of a layer passes `test`. */
function isInside(graph: SceneGraph, layer: SceneNode, test: (around: SceneNode) => boolean) {
  let around = layer.parentId ? graph.getNode(layer.parentId) : undefined
  while (around && !test(around))
    around = around.parentId ? graph.getNode(around.parentId) : undefined
  return around !== undefined
}

/** Whether a layer's structure is the user's to change: unlocked, and no component's. */
function isRestructurable(graph: SceneGraph, layer: SceneNode): boolean {
  return !layer.locked && !isInside(graph, layer, ({ type }) => ownsComponentTree(type))
}

/** Whether a paint is still drawn in the variable's color, so binding it changes nothing. */
function showsVariable(graph: SceneGraph, layer: SceneNode, fix: BindVariableFix): boolean {
  const [, list, index] = /^(fills|strokes)\/(\d+)\/color$/.exec(fix.path) ?? []
  if (!list) return false
  const paint = list === 'fills' ? layer.fills.at(Number(index)) : layer.strokes.at(Number(index))
  if (!paint || ('type' in paint && paint.type !== 'SOLID')) return false
  const color = graph.resolveColorVariableForNode(layer.id, fix.variableId)
  return color !== undefined && colorToHex(color) === colorToHex(paint.color)
}

/**
 * Fixes accepted so far. Bindings are written as they come, since a later fix may depend on
 * them; the rest waits, so that each layer is updated once and no fix looks for a layer that
 * another one removed.
 */
class FixPlan {
  private readonly values = new Map<string, Record<string, unknown>>()
  private readonly frames = new Set<string>()
  private readonly instances = new Map<string, string>()
  private readonly orders = new Map<string, readonly string[]>()
  private readonly deletions = new Set<string>()

  constructor(private readonly target: LintFixTarget) {}

  /** Takes a fix if it still holds for the layer as it is now. */
  accept(layer: SceneNode, fix: LintFix): boolean {
    switch (fix.kind) {
      case 'bind-variable':
        return this.bind(layer, fix)
      case 'set':
        return this.set(layer, fix.changes)
      case 'convert-to-frame':
        return layer.type === 'GROUP' && this.restructure(layer, this.frames)
      case 'reorder':
        return this.reorder(layer, fix.childIds)
      case 'delete':
        // Someone made it visible again meanwhile, so it is not to delete.
        return !layer.visible && this.restructure(layer, this.deletions)
      case 'use-component':
        return this.instantiate(layer, fix.componentId)
      default:
        return false
    }
  }

  /** Writes what waits; returns how many accepted fixes could not be made after all. */
  carryOut(): number {
    const { graph } = this.target
    let failed = 0
    for (const [layerId, changes] of this.values) this.target.updateNode(layerId, changes)
    for (const [layerId, childIds] of this.orders) this.target.reorder(layerId, childIds)
    for (const layerId of this.frames) this.target.convertToFrame(layerId)
    for (const [layerId, componentId] of this.instances)
      if (!this.target.replaceWithInstance(layerId, componentId)) failed++
    const outermost = [...this.deletions].filter((layerId) => {
      const layer = graph.getNode(layerId)
      return layer && !isInside(graph, layer, ({ id }) => this.deletions.has(id))
    })
    if (outermost.length > 0) this.target.deleteNodes(outermost)
    return failed
  }

  private bind(layer: SceneNode, fix: BindVariableFix): boolean {
    const { graph } = this.target
    const { path, variableId, value } = fix
    if (layer.boundVariables[path] === variableId) return false
    const holds = isNumericVariableBindingField(path)
      ? graph.variables.get(variableId)?.type === 'FLOAT'
      : showsVariable(graph, layer, fix)
    if (!holds) return false
    if (value !== undefined && Reflect.get(layer, path) !== value)
      this.target.updateNode(layer.id, { [path]: value })
    this.target.bindVariable(layer.id, path, variableId)
    return true
  }

  private set(layer: SceneNode, changes: Readonly<Record<string, unknown>>): boolean {
    const different = Object.entries(changes).filter(
      ([property, value]) => Reflect.get(layer, property) !== value
    )
    if (different.length === 0) return false
    this.values.set(
      layer.id,
      Object.assign(this.values.get(layer.id) ?? {}, Object.fromEntries(different))
    )
    return true
  }

  private reorder(layer: SceneNode, childIds: readonly string[]): boolean {
    if (this.orders.has(layer.id) || !isRestructurable(this.target.graph, layer)) return false
    // Layers came or went since the check, or are in that order already.
    if (!isEqual(layer.childIds.toSorted(), [...childIds].sort())) return false
    if (isEqual(layer.childIds, childIds)) return false
    this.orders.set(layer.id, childIds)
    return true
  }

  private restructure(layer: SceneNode, planned: Set<string>): boolean {
    if (planned.has(layer.id) || !isRestructurable(this.target.graph, layer)) return false
    planned.add(layer.id)
    return true
  }

  private instantiate(layer: SceneNode, componentId: string): boolean {
    const { graph } = this.target
    if (layer.type !== 'FRAME' || this.instances.has(layer.id)) return false
    if (graph.getNode(componentId)?.type !== 'COMPONENT') return false
    if (!isRestructurable(graph, layer)) return false
    this.instances.set(layer.id, componentId)
    return true
  }
}

/**
 * Applies the fixes that still hold for the document as it is now, which may have changed since
 * the check. Returns how many applied.
 */
export function applyLintFixes(target: LintFixTarget, requests: readonly LintFixRequest[]): number {
  const plan = new FixPlan(target)
  let applied = 0
  for (const { nodeId, fix } of requests) {
    const layer = target.graph.getNode(nodeId)
    if (layer && plan.accept(layer, fix)) applied++
  }
  return applied - plan.carryOut()
}
