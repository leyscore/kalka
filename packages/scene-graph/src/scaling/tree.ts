import type { SceneGraph } from '../index'
import { findInstanceAncestor } from '../instances'
import { layersInside } from '../tree'
import type { NodeType, SceneNode } from '../types'
import { scaleVariableBindingUnits } from '../variables/units'
import { scaleNodeChanges } from './node'

const LEAST_SCALE = 0.01

/** What Figma's Scale tool doesn't take. */
const FIXED_TYPES = new Set<NodeType>([
  'CANVAS',
  'SECTION',
  'CONNECTOR',
  'SHAPE_WITH_TEXT',
  'ROUNDED_RECTANGLE'
])

export function canRescaleNode({ type }: SceneNode): boolean {
  return !FIXED_TYPES.has(type)
}

/** A layer and all those inside it. */
export function collectScaleTree(graph: SceneGraph, rootId: string): SceneNode[] {
  const root = graph.getNode(rootId)
  return root ? [root, ...layersInside(graph, root)] : []
}

function assertScale(scale: number): void {
  if (!Number.isFinite(scale)) throw new TypeError('Scale must be a finite number')
  if (scale < LEAST_SCALE) throw new RangeError(`Scale must be at least ${LEAST_SCALE}`)
}

/**
 * Scales a layer, whose top-left corner stays in place, from what `collectScaleTree` gave before.
 * While the Scale tool is dragged, each move so starts from copies of the layers as they were.
 * Starting from the last move would add up what each rounds.
 */
export function rescaleNodeTreeFrom(
  graph: SceneGraph,
  originals: readonly SceneNode[],
  rootId: string,
  scale: number
): void {
  assertScale(scale)
  for (const original of originals) {
    const { id, componentScale } = original
    // An instance's layers note by how much they differ from the component's.
    const isInInstance = findInstanceAncestor(graph, id) !== undefined
    graph.updateNode(id, {
      ...scaleNodeChanges(original, scale, id !== rootId),
      ...scaleVariableBindingUnits(original, scale),
      componentScale: isInInstance ? componentScale * scale : componentScale
    })
  }
}

/** Scales a layer as it is now, like the plugin API's `rescale()`. */
export function rescaleNodeTree(graph: SceneGraph, rootId: string, scale: number): void {
  assertScale(scale)
  const layers = collectScaleTree(graph, rootId)
  if (layers.length === 0 || !canRescaleNode(layers[0]))
    throw new Error('rescale() is not supported on this node')
  rescaleNodeTreeFrom(graph, layers, rootId, scale)
}
