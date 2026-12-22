import type { Fill, SceneGraph, SceneNode } from '@kalka/scene-graph'
import type { Color, Size } from '@kalka/scene-graph/primitives'

export interface DescribeIssue {
  severity: 'error' | 'warning' | 'info'
  message: string
  suggestion?: string
}

/** Looks at one layer for one kind of mistake. */
export type Check = (subject: Subject) => Iterable<DescribeIssue>

/** One direction of a flex container: which side it measures, and the padding along it. */
export interface Axis {
  side: keyof Size
  padding: (layer: SceneNode) => number
}

const ACROSS: Axis = {
  side: 'width',
  padding: ({ paddingLeft, paddingRight }) => paddingLeft + paddingRight
}
const DOWN: Axis = {
  side: 'height',
  padding: ({ paddingTop, paddingBottom }) => paddingTop + paddingBottom
}

/** The layer being checked, with what the checks keep asking about it. */
export interface Subject {
  layer: SceneNode
  graph: SceneGraph
  /** The grid spacing should follow. */
  grid: number
  /** Its visible children. */
  children: SceneNode[]
  /** Those that take part in its layout, so not the absolutely positioned ones. */
  flow: SceneNode[]
  /** The direction children follow each other in, and the one across it. */
  main: Axis
  cross: Axis
}

export function subjectOf(layer: SceneNode, graph: SceneGraph, grid: number): Subject {
  const children = graph.getChildren(layer.id).filter((child) => child.visible)
  const row = layer.layoutMode === 'HORIZONTAL'
  return {
    layer,
    graph,
    grid,
    children,
    flow: children.filter((child) => child.layoutPositioning !== 'ABSOLUTE'),
    main: row ? ACROSS : DOWN,
    cross: row ? DOWN : ACROSS
  }
}

export const isContainer = ({ type }: SceneNode): boolean =>
  type === 'FRAME' || type === 'COMPONENT' || type === 'INSTANCE'

export const isFlex = ({ layoutMode }: SceneNode): boolean => layoutMode !== 'NONE'

export const showsPaint = (paints: ReadonlyArray<{ visible: boolean }>): boolean =>
  paints.some((paint) => paint.visible)

export const solidFill = ({ fills }: SceneNode): Fill | undefined =>
  fills.find((fill) => fill.visible && fill.type === 'SOLID')

export const showsImage = ({ fills }: SceneNode): boolean =>
  fills.some((fill) => fill.visible && fill.type === 'IMAGE')

export const paddings = (layer: SceneNode): [number, number, number, number] => [
  layer.paddingTop,
  layer.paddingRight,
  layer.paddingBottom,
  layer.paddingLeft
]

/** The color behind a layer: that of the nearest ancestor filled enough to hide what is under it. */
export function backgroundOf(layer: SceneNode, graph: SceneGraph): Color | null {
  for (let above = layer.parentId; above !== null;) {
    const ancestor = graph.getNode(above)
    if (!ancestor) return null
    const fill = ancestor.fills.find(
      ({ visible, type, opacity }) => visible && type === 'SOLID' && opacity > 0.5
    )
    if (fill) return fill.color
    above = ancestor.parentId
  }
  return null
}

/** A small, painted, rounded container with something in it is taken for a button. */
export function looksLikeButton(layer: SceneNode): boolean {
  const { width, height, fills, strokes, cornerRadius, childIds } = layer
  const buttonSized = width <= 200 && height >= 28 && height <= 50
  const painted = fills.length + strokes.length > 0
  return isContainer(layer) && buttonSized && painted && cornerRadius >= 2 && childIds.length > 0
}
