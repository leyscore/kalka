import {
  layoutSizing,
  layoutSizingOptions,
  layoutSizingUpdates,
  type LayoutSizing,
  type LayoutSizingAxis,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

export type LayoutAxis = 'width' | 'height'
export type SizeLimitProp = 'minWidth' | 'maxWidth' | 'minHeight' | 'maxHeight'

export const SIZING_AXIS: Record<LayoutAxis, LayoutSizingAxis> = {
  width: 'HORIZONTAL',
  height: 'VERTICAL'
}

/** The side of a layer that each limit bounds. */
export const LIMITED_AXIS: Record<SizeLimitProp, LayoutAxis> = {
  minWidth: 'width',
  maxWidth: 'width',
  minHeight: 'height',
  maxHeight: 'height'
}

export function axisSizing(
  graph: SceneGraph,
  layer: SceneNode | null,
  axis: LayoutAxis
): LayoutSizing {
  return layer ? layoutSizing(graph, layer, SIZING_AXIS[axis]) : 'FIXED'
}

/** What makes a layer hug, fill or keep its size along one side, leaving the other as it is. */
export function axisSizingChanges(
  graph: SceneGraph,
  layer: SceneNode,
  axis: LayoutAxis,
  sizing: LayoutSizing
): Partial<SceneNode> {
  return layoutSizingUpdates(graph, layer, SIZING_AXIS[axis], sizing)
}

/** The sizings a layer can take; one outside auto layout still shows that its size is fixed. */
export function sizingChoices(graph: SceneGraph, layer: SceneNode | null): LayoutSizing[] {
  const choices = layer ? layoutSizingOptions(graph, layer) : []
  return choices.length > 0 ? choices : ['FIXED']
}
