import type { SceneGraph } from './index'
import { parentOf } from './tree'
import type { LayoutSizing, SceneNode, TextAutoResize } from './types'

/**
 * Fixed, hug or fill, for one side of a layer. No field holds that answer: Figma spreads it over
 * the layer and its parent. A layer fills with its `layoutGrow` along the parent's direction and
 * with its `layoutAlignSelf` across it. A frame hugs through `primaryAxisSizing` and
 * `counterAxisSizing`, a text through `textAutoResize`.
 */
export type LayoutSizingAxis = 'HORIZONTAL' | 'VERTICAL'

const HUG_FIELDS = { along: 'primaryAxisSizing', across: 'counterAxisSizing' } as const

/** How an axis runs relative to a frame's direction; null for a frame without auto layout. */
function runs(axis: LayoutSizingAxis, { layoutMode }: SceneNode): keyof typeof HUG_FIELDS | null {
  if (layoutMode === 'NONE') return null
  // A grid is filled row by row, so it counts as horizontal.
  const isVertical = layoutMode === 'VERTICAL'
  return isVertical === (axis === 'VERTICAL') ? 'along' : 'across'
}

const TEXT_HUGS: Record<TextAutoResize, readonly LayoutSizingAxis[]> = {
  NONE: [],
  TRUNCATE: [],
  HEIGHT: ['VERTICAL'],
  WIDTH_AND_HEIGHT: ['HORIZONTAL', 'VERTICAL']
}

function hugsContent(node: SceneNode, axis: LayoutSizingAxis): boolean {
  if (node.type === 'TEXT') return TEXT_HUGS[node.textAutoResize].includes(axis)
  const run = runs(axis, node)
  return run !== null && node[HUG_FIELDS[run]] === 'HUG'
}

/** Whether a frame stretches the children that leave their own alignment on auto. */
function stretchesChildren(frame: SceneNode): boolean {
  return frame.counterAxisAlign === 'STRETCH' && frame.layoutMode !== 'GRID'
}

function fillsFrame(node: SceneNode, frame: SceneNode, axis: LayoutSizingAxis): boolean {
  if (runs(axis, frame) === 'along') return node.layoutGrow > 0
  if (node.layoutAlignSelf === 'AUTO') return stretchesChildren(frame)
  return node.layoutAlignSelf === 'STRETCH'
}

/** Whether a frame places its layers, rather than leave them where they are put. */
const isAutoLayout = (frame: SceneNode | undefined) => (frame?.layoutMode ?? 'NONE') !== 'NONE'

const SIZINGS: readonly LayoutSizing[] = ['FIXED', 'HUG', 'FILL']

/** How a layer sizes, given the parent it is in, and what sizes it otherwise. */
export class LayerSizing {
  /** The parent when its auto layout places the layer, which it must for the layer to fill it. */
  private readonly frame: SceneNode | null

  constructor(
    private readonly node: SceneNode,
    private readonly parent: SceneNode | undefined
  ) {
    const isPlaced = parent && isAutoLayout(parent) && node.layoutPositioning !== 'ABSOLUTE'
    this.frame = isPlaced ? parent : null
  }

  static of(graph: SceneGraph, node: SceneNode): LayerSizing {
    return new LayerSizing(node, parentOf(graph, node))
  }

  on(axis: LayoutSizingAxis): LayoutSizing {
    const { frame, node } = this
    if (frame && fillsFrame(node, frame, axis)) return 'FILL'
    // A text that no auto layout places counts as fixed in Figma, even as it grows with its content.
    const canHug = frame !== null || isAutoLayout(node)
    return canHug && hugsContent(node, axis) ? 'HUG' : 'FIXED'
  }

  /** The sizings a menu can offer, whichever the axis. */
  options(): LayoutSizing[] {
    return SIZINGS.filter((sizing) => !this.refusal(sizing))
  }

  /** Why the layer can't take a sizing, worded as Figma's plugin API does; undefined if it can. */
  refusal(sizing: LayoutSizing): string | undefined {
    const { node } = this
    const isFrame = isAutoLayout(node)
    const isChild = isAutoLayout(this.parent)
    if (!isFrame && !isChild)
      return 'node must be an auto-layout frame or a child of an auto-layout frame'
    if (sizing === 'FILL') {
      if (!isChild) return 'FILL can only be set on children of auto-layout frames'
      if (!this.frame) return 'FILL cannot be set on absolute positioned auto-layout children'
    }
    if (sizing === 'HUG' && !isFrame && node.type !== 'TEXT')
      return 'HUG can only be set on auto-layout frames or text children of auto-layout frames'
    return undefined
  }

  /**
   * What to write for the layer to size this way on an axis, without what it holds already. Empty
   * for a sizing that it refuses.
   */
  changes(axis: LayoutSizingAxis, sizing: LayoutSizing): Partial<SceneNode> {
    if (this.refusal(sizing)) return {}
    const { frame, node } = this
    const shouldHug = sizing === 'HUG'
    const changes = frame ? fillChanges(node, frame, axis, sizing === 'FILL') : {}
    const run = runs(axis, node)
    if (run && (node[HUG_FIELDS[run]] === 'HUG') !== shouldHug) {
      changes[HUG_FIELDS[run]] = shouldHug ? 'HUG' : 'FIXED'
    }
    return node.type === 'TEXT' ? { ...changes, ...this.textResize(axis, shouldHug) } : changes
  }

  /** The resizing that hugs a text on one axis or stops to, and leaves its other axis as it is. */
  private textResize(axis: LayoutSizingAxis, shouldHug: boolean): Partial<SceneNode> {
    const hugs = (side: LayoutSizingAxis) => (side === axis ? shouldHug : this.on(side) === 'HUG')
    let resize: TextAutoResize = 'NONE'
    if (hugs('VERTICAL')) resize = hugs('HORIZONTAL') ? 'WIDTH_AND_HEIGHT' : 'HEIGHT'
    const current = this.node.textAutoResize
    // A truncated text is already fixed, and has to stay truncated.
    const isSame = resize === current || (resize === 'NONE' && current === 'TRUNCATE')
    return isSame ? {} : { textAutoResize: resize }
  }

  /**
   * How the parent has to change when a child is set to fill it: a parent that hugs on that axis
   * keeps its present size instead, as Figma does. Otherwise each would wait for the other's size,
   * and the child would collapse.
   */
  static filledParent(graph: SceneGraph, node: SceneNode, axis: LayoutSizingAxis) {
    const { frame } = LayerSizing.of(graph, node)
    if (!frame) return undefined
    const sizing = LayerSizing.of(graph, frame)
    if (sizing.on(axis) !== 'HUG') return undefined
    return { id: frame.id, updates: sizing.changes(axis, 'FIXED') }
  }
}

/** What makes a node fill its frame on an axis, or stop, if it doesn't already. */
function fillChanges(
  node: SceneNode,
  frame: SceneNode,
  axis: LayoutSizingAxis,
  shouldFill: boolean
): Partial<SceneNode> {
  const fills = fillsFrame(node, frame, axis)
  if (runs(axis, frame) === 'along') {
    return fills === shouldFill ? {} : { layoutGrow: Number(shouldFill) }
  }
  // Filling is written on the node even when the frame stretches it, so it outlasts the frame's.
  if (shouldFill) return node.layoutAlignSelf === 'STRETCH' ? {} : { layoutAlignSelf: 'STRETCH' }
  if (!fills) return {}
  return { layoutAlignSelf: stretchesChildren(frame) ? 'MIN' : 'AUTO' }
}
