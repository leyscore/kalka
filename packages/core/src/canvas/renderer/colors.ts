import type { Fill, SceneGraph, SceneNode } from '@kalka/scene-graph'
import {
  getFillOkHCL,
  getStrokeOkHCL,
  normalizeColor,
  resolveOkHCLForPreview,
  resolveRGBAForPreview,
  type RenderColorSpace
} from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'

type PaintList = 'fills' | 'strokes'

/** A paint's color before conversion: bound to a variable, or given in OkHCL. */
function intendedColor(
  list: PaintList,
  index: number,
  node: SceneNode,
  graph: SceneGraph,
  colorSpace: RenderColorSpace
): Color | null {
  const spaces = { documentColorSpace: graph.documentColorSpace, colorSpace }
  const variable = node.boundVariables[`${list}/${index}/color`]
  const bound = variable ? graph.resolveColorVariableForNode(node.id, variable) : undefined
  if (bound) return resolveRGBAForPreview(bound, spaces).color
  const okhcl = (list === 'fills' ? getFillOkHCL : getStrokeOkHCL)(node, index)
  return okhcl ? resolveOkHCLForPreview(okhcl.color, spaces).color : null
}

/**
 * The color a solid paint draws in: its variable's, its OkHCL color, or its own. One bound to a
 * variable that no longer resolves is converted between color spaces; a plain one is left alone.
 */
export function resolvePaintColor(
  list: PaintList,
  color: Color,
  index: number,
  node: SceneNode,
  graph: SceneGraph,
  colorSpace: RenderColorSpace = 'srgb'
): Color {
  const intended = intendedColor(list, index, node, graph, colorSpace)
  if (intended) return intended
  if (!node.boundVariables[`${list}/${index}/color`]) return normalizeColor(color)
  return resolveStopColor(list, color, index, node, graph, colorSpace)
}

/** A gradient stop's color, converted to `colorSpace` even when nothing overrides it. */
export function resolveStopColor(
  list: PaintList,
  color: Color,
  index: number,
  node: SceneNode,
  graph: SceneGraph,
  colorSpace: RenderColorSpace = 'srgb'
): Color {
  return (
    intendedColor(list, index, node, graph, colorSpace) ??
    resolveRGBAForPreview(color, { documentColorSpace: graph.documentColorSpace, colorSpace }).color
  )
}

export function resolveFillColor(
  fill: Pick<Fill, 'color'>,
  index: number,
  node: SceneNode,
  graph: SceneGraph,
  colorSpace: RenderColorSpace
): Color {
  return resolvePaintColor('fills', fill.color, index, node, graph, colorSpace)
}
