import { isNumericVariableBindingField, type SceneGraph, type SceneNode } from '@kalka/scene-graph'
import { colorToHex } from '@kalka/scene-graph/color'

import { replaceWithInstance } from '#core/design-system/components'

import type { LintFix, LintMessage } from './types'
import { ownsComponentTree } from './utils'

/** A fix for the layer it was reported on. A `LintMessage` with a `fix` is one. */
export interface LintFixRequest {
  nodeId: string
  fix: LintFix
}

/**
 * Where fixes are written. The editor supplies undoable actions; headless callers write the
 * graph directly with {@link graphFixTarget}.
 */
export interface LintFixTarget {
  readonly graph: SceneGraph
  updateNode(nodeId: string, changes: Partial<SceneNode>): void
  bindVariable(nodeId: string, path: string, variableId: string): void
  convertToFrame(nodeId: string): void
  /** Deletes layers with their children; none of them is inside another. */
  deleteNodes(nodeIds: readonly string[]): void
  /** Puts an instance of a component where a copy of its element is; see `replaceWithInstance`. */
  replaceWithInstance(nodeId: string, componentId: string): boolean
}

export function graphFixTarget(graph: SceneGraph): LintFixTarget {
  return {
    graph,
    updateNode: (nodeId, changes) => graph.updateNode(nodeId, changes),
    bindVariable: (nodeId, path, variableId) => graph.bindVariable(nodeId, path, variableId),
    convertToFrame: (nodeId) => graph.updateNode(nodeId, { type: 'FRAME' }),
    deleteNodes: (nodeIds) => {
      for (const nodeId of nodeIds) graph.deleteNode(nodeId)
    },
    replaceWithInstance: (nodeId, componentId) =>
      replaceWithInstance(graph, nodeId, componentId) !== null
  }
}

/** The safe fixes of a lint run, which apply together without review. */
export function safeFixes(messages: readonly LintMessage[]): LintFixRequest[] {
  return messages.flatMap(({ nodeId, fix }) => (fix ? [{ nodeId, fix }] : []))
}

const PAINT_PATH = /^(fills|strokes)\/(\d+)\/color$/

/**
 * Binding is safe only while the paint still shows the variable's color: a paint edited since
 * the lint run would change appearance, so its fix is skipped.
 */
function canBind(graph: SceneGraph, node: SceneNode, path: string, variableId: string): boolean {
  if (node.boundVariables[path] === variableId) return false
  // A number takes the variable's value as it is bound, which the fix itself says it changes.
  if (isNumericVariableBindingField(path)) return graph.variables.get(variableId)?.type === 'FLOAT'
  const match = PAINT_PATH.exec(path)
  if (!match) return false
  const index = Number(match[2])
  const paint = match[1] === 'fills' ? node.fills.at(index) : node.strokes.at(index)
  const color = graph.resolveColorVariableForNode(node.id, variableId)
  if (!paint || !color || ('type' in paint && paint.type !== 'SOLID')) return false
  return colorToHex({ ...paint.color, a: 1 }) === colorToHex({ ...color, a: 1 })
}

function* ancestors(graph: SceneGraph, node: SceneNode): Generator<SceneNode> {
  for (let id = node.parentId; id;) {
    const parent = graph.getNode(id)
    if (!parent) return
    yield parent
    id = parent.parentId
  }
}

/**
 * Structural fixes apply only where the layer's structure is the user's to change: not locked,
 * and not inside a component or an instance.
 */
function canRestructure(graph: SceneGraph, node: SceneNode): boolean {
  if (node.locked) return false
  for (const parent of ancestors(graph, node)) if (ownsComponentTree(parent.type)) return false
  return true
}

function hasAncestorIn(graph: SceneGraph, node: SceneNode, ids: ReadonlySet<string>): boolean {
  for (const parent of ancestors(graph, node)) if (ids.has(parent.id)) return true
  return false
}

/**
 * Applies fixes that still hold against the current graph. Changes to one layer merge into a
 * single update, and deletions run last so other fixes still find their layers. Returns the
 * number of fixes applied.
 */
interface FixBatch {
  updates: Map<string, Partial<SceneNode>>
  conversions: Set<string>
  deletions: Set<string>
  replacements: Map<string, string>
}

function bindNow(target: LintFixTarget, node: SceneNode, fix: LintFix & { kind: 'bind-variable' }) {
  if (!canBind(target.graph, node, fix.path, fix.variableId)) return false
  if (fix.value !== undefined && Reflect.get(node, fix.path) !== fix.value)
    target.updateNode(node.id, { [fix.path]: fix.value })
  target.bindVariable(node.id, fix.path, fix.variableId)
  return true
}

function queueSet(batch: FixBatch, node: SceneNode, changes: Record<string, unknown>): boolean {
  const changed = Object.fromEntries(
    Object.entries(changes).filter(([key, value]) => Reflect.get(node, key) !== value)
  )
  if (Object.keys(changed).length === 0) return false
  batch.updates.set(node.id, { ...batch.updates.get(node.id), ...changed })
  return true
}

function queueComponent(graph: SceneGraph, batch: FixBatch, node: SceneNode, componentId: string) {
  if (node.type !== 'FRAME' || batch.replacements.has(node.id) || !canRestructure(graph, node))
    return false
  if (graph.getNode(componentId)?.type !== 'COMPONENT') return false
  batch.replacements.set(node.id, componentId)
  return true
}

/** Takes one fix: applies it now or queues it for the batch. Returns whether it holds. */
function takeFix(target: LintFixTarget, batch: FixBatch, node: SceneNode, fix: LintFix): boolean {
  const { graph } = target
  switch (fix.kind) {
    case 'bind-variable':
      return bindNow(target, node, fix)
    case 'use-component':
      return queueComponent(graph, batch, node, fix.componentId)
    case 'set':
      return queueSet(batch, node, fix.changes)
    case 'convert-to-frame':
      if (node.type !== 'GROUP' || batch.conversions.has(node.id) || !canRestructure(graph, node))
        return false
      batch.conversions.add(node.id)
      return true
    case 'delete':
      // Only a layer that is still hidden: one shown since the check is in use.
      if (node.visible || batch.deletions.has(node.id) || !canRestructure(graph, node)) return false
      batch.deletions.add(node.id)
      return true
    default:
      return false
  }
}

/**
 * Applies fixes that still hold against the current graph. Changes to one layer merge into a
 * single update, and deletions run last so other fixes still find their layers. Returns the
 * number of fixes applied.
 */
export function applyLintFixes(target: LintFixTarget, requests: readonly LintFixRequest[]): number {
  const { graph } = target
  const batch: FixBatch = {
    updates: new Map(),
    conversions: new Set(),
    deletions: new Set(),
    replacements: new Map()
  }
  let applied = 0
  for (const { nodeId, fix } of requests) {
    const node = graph.getNode(nodeId)
    if (node && takeFix(target, batch, node, fix)) applied++
  }
  for (const [nodeId, changes] of batch.updates) target.updateNode(nodeId, changes)
  for (const nodeId of batch.conversions) target.convertToFrame(nodeId)
  for (const [nodeId, componentId] of batch.replacements) {
    if (!target.replaceWithInstance(nodeId, componentId)) applied--
  }
  const roots = [...batch.deletions].filter((nodeId) => {
    const node = graph.getNode(nodeId)
    return node ? !hasAncestorIn(graph, node, batch.deletions) : false
  })
  if (roots.length > 0) target.deleteNodes(roots)
  return applied
}
