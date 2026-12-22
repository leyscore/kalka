import {
  fitEnclosingGroups,
  type Fill,
  undoGroupFit,
  type GroupFit,
  type GroupFitOptions,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import { copyFills } from '@kalka/scene-graph/copy'

import { canMakeBooleanSourceNode, groupFitOptions } from '#core/canvas/boolean'
import type { TreePlace } from '#core/editor/history/place'
import { restoreSubtree, snapshotSubtree } from '#core/editor/history/subtree'
import { drawingHolding } from '#core/editor/page-elements/drawings'
import type { EditorContext } from '#core/editor/types'

import { inStackOrder, recordWrap, spotOfTopmost, wrapNodes } from './container-wrap'
import { flattenSelected } from './flatten'
import { editLayersIn, replaceableSiblings } from './selection'

/** The operations, with the name Figma gives a layer made with each. */
const OPERATION_NAMES = {
  UNION: 'Union',
  SUBTRACT: 'Subtract',
  INTERSECT: 'Intersect',
  EXCLUDE: 'Exclude'
} as const

export type BooleanOperation = keyof typeof OPERATION_NAMES

/**
 * Combines sibling layers in a boolean operation painted with `look`, for the editor and the
 * plugin API. Figma sizes a boolean to its result, and the groups around it follow: `fit` is
 * what that changed, for undo.
 */
export function combineLayers(
  graph: SceneGraph,
  operation: BooleanOperation,
  layers: readonly SceneNode[],
  spot: TreePlace,
  look: Partial<SceneNode>,
  fitOptions: GroupFitOptions
): { node: SceneNode; fit: GroupFit | null } {
  const node = wrapNodes(graph, 'BOOLEAN_OPERATION', layers, spot, {
    name: OPERATION_NAMES[operation],
    booleanOperation: operation,
    ...look
  })
  return { node, fit: fitEnclosingGroups(graph, [node.id], fitOptions) }
}

/**
 * The paint of the one path that comes of combining `operands` in an SVG. Shapes drawn by their
 * stroke alone are common there, and would leave a path nobody sees.
 */
function pathFills(painted: SceneNode, operands: readonly SceneNode[]): Fill[] {
  if (painted.fills.length > 0) return painted.fills
  const filled = operands.findLast(({ fills }) => fills.length > 0)
  return (
    filled?.fills ??
    painted.strokes.map(({ color, opacity, visible }) => ({
      type: 'SOLID',
      color,
      opacity,
      visible
    }))
  )
}

/** The canvas's boolean commands; returns the new layer, or null when these cannot be combined. */
export function booleanOperationSelected(
  ctx: EditorContext,
  selection: SceneNode[],
  operation: BooleanOperation
): string | null {
  const found = replaceableSiblings(ctx, selection)
  if (!found || found.siblings.length < 2) return null
  const { parent, siblings } = found
  if (!siblings.every((layer) => canMakeBooleanSourceNode(layer, ctx.graph))) return null

  // An SVG knows no operation between shapes, only the path that comes of it.
  const isDrawn = drawingHolding(ctx.graph, parent.id) !== null
  if (isDrawn && !ctx.getRenderer()) return null

  return editLayersIn(ctx, parent.id, OPERATION_NAMES[operation], () => {
    const operands = inStackOrder(ctx.graph, siblings, parent.id)
    const spot = spotOfTopmost(parent, operands)
    // Figma fills the result like the topmost layer, or like the base when it subtracts from it.
    const painted = operation === 'SUBTRACT' ? operands[0] : operands[operands.length - 1]
    const look = {
      fills: copyFills(isDrawn ? pathFills(painted, operands) : painted.fills),
      strokes: []
    }
    const copies = snapshotSubtree(ctx.graph, ...operands.map(({ id }) => id))
    let fit: GroupFit | null = null

    const combine = (removed?: Partial<SceneNode>) => {
      const present = operands.flatMap(({ id }) => ctx.graph.getNode(id) ?? [])
      const options = groupFitOptions(ctx.getRenderer(), ctx.graph)
      const made = combineLayers(ctx.graph, operation, present, spot, removed ?? look, options)
      fit = made.fit
      return made.node
    }
    const id = recordWrap(ctx, OPERATION_NAMES[operation], operands, combine, () => {
      // The groups around the boolean go back first, so the operands' places mean what they did.
      if (fit) undoGroupFit(ctx.graph, fit)
      // An operand deleted since then, such as by someone else in the file, comes back too.
      for (const { id } of operands)
        if (!ctx.graph.getNode(id)) restoreSubtree(ctx.graph, copies, id, parent.id)
    })
    const made = isDrawn ? ctx.graph.getNode(id) : undefined
    return made ? flattenSelected(ctx, [made]) : id
  })
}
