import { omitBy } from 'es-toolkit/object'
import { isUndefined } from 'es-toolkit/predicate'

import { styleAfterFieldChanges } from './css-model/sync'
import { relockNode, writingNodes } from './node-lock'
import { textCacheInvalidationChanges } from './text-picture'
import type { SceneNode } from './types'
import { normalizeVectorNetwork } from './vector-network'

/** Called with a layer and what is about to change in it. */
export type NodePreviewObserver = (node: SceneNode, changes: Partial<SceneNode>) => void

/** What a preview needs of a graph. */
interface PreviewGraph {
  getNode(id: string): SceneNode | undefined
  clearAbsPosCache(): void
  /** Counts the previews, for what draws them to see that there is a new one. */
  positionPreviewVersion: number
  readonly isApplyingLayout: boolean
  readonly isApplyingDerivedLayout: boolean
}

/** The fields that decide where a layer, or those inside it, are on the canvas. */
const PLACING_FIELDS: ReadonlySet<string> = new Set<keyof SceneNode>([
  'x',
  'y',
  'width',
  'height',
  'rotation',
  'flipX',
  'flipY',
  'parentId'
])

/**
 * Changes a layer as a gesture goes on, without the events of a real change, which comes once the
 * gesture ends. Returns all that changed in it, or null when nothing did.
 */
export function updateNodePreview(
  graph: PreviewGraph,
  id: string,
  requested: Partial<SceneNode>,
  beforeUpdate?: NodePreviewObserver
): Partial<SceneNode> | null {
  const node = graph.getNode(id)
  if (!node) return null
  const changes: Partial<SceneNode> = omitBy(requested, isUndefined)
  const fields = Object.keys(changes) as (keyof SceneNode)[]
  if (fields.every((field) => changes[field] === node[field])) return null
  if (fields.some((field) => PLACING_FIELDS.has(field))) graph.clearAbsPosCache()

  const applied = { ...changes }
  if (node.type === 'TEXT')
    Object.assign(applied, textCacheInvalidationChanges(node, changes), changes)
  if (changes.vectorNetwork) applied.vectorNetwork = normalizeVectorNetwork(changes.vectorNetwork)
  // CSS that a person wrote for these fields would hide the gesture. Layout doesn't touch it.
  const isLayout = graph.isApplyingLayout || graph.isApplyingDerivedLayout
  if (!isLayout && !('style' in changes)) {
    const style = styleAfterFieldChanges(node, fields)
    if (style) applied.style = style
  }

  beforeUpdate?.(node, applied)
  graph.positionPreviewVersion++
  writingNodes(() => Object.assign(node, applied))
  relockNode(node)
  return applied
}
