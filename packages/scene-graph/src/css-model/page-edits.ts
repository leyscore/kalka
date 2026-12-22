import type { SceneNode } from '../types'
import { styleEdits } from './sync'
import { type CSSDeclarations, px } from './types'

const PLACED = /(?:^|;)\s*position\s*:\s*(?:absolute|fixed)\b/i

/**
 * Whether the page a layer was written in lays it out, as a grid does its cells, though the frame
 * around it has no auto layout: such a layer is free among the others only on the canvas. `inline`
 * is what its element's `style` attribute says.
 */
export function laidOutByPage(
  node: SceneNode,
  parent: SceneNode | undefined,
  inline: string
): boolean {
  return (
    parent !== undefined &&
    parent.type !== 'CANVAS' &&
    parent.layoutMode === 'NONE' &&
    node.layoutPositioning !== 'ABSOLUTE' &&
    !PLACED.test(inline)
  )
}

/** How far a `style` attribute already moves its element from where its page lays it out. */
function offsetIn(inline: string, side: 'left' | 'top'): number {
  const offset = new RegExp(`(?:^|;)\\s*${side}\\s*:\\s*(-?[\\d.]+)px`, 'i').exec(inline)
  return Number(offset?.[1] ?? 0)
}

/**
 * The side of a layer an edit leaves alone, once the edit has its element count padding and
 * borders in its size: a side in pixels of a page that left them out has to be said with them, or
 * a drag of the bottom edge would also make it narrower. Pixels come from the `style` attribute,
 * or are the width of an artboard; a side that follows its content or its page stays free.
 */
function untouchedSide(edits: CSSDeclarations, layer: SceneNode, inline: string): CSSDeclarations {
  if (!('box-sizing' in edits)) return {}
  const inPixels = (side: 'width' | 'height') =>
    new RegExp(`(?:^|;)\\s*${side}\\s*:\\s*[\\d.]+px`, 'i').test(inline)
  const kept: CSSDeclarations = {}
  if (!('width' in edits) && (layer.written !== null || inPixels('width')))
    kept.width = px(layer.width)
  if (!('height' in edits) && inPixels('height')) kept.height = px(layer.height)
  return kept
}

/**
 * {@link styleEdits} for a layer drawn by its element in the page it was written in. One that the
 * page lays out moves from its place there, which stays its own, so nothing around it moves.
 */
export function pageStyleEdits(
  before: SceneNode,
  after: SceneNode,
  parent: SceneNode | undefined,
  inline: string
): CSSDeclarations {
  const changed = styleEdits(before, after, parent)
  const edits = { ...changed, ...untouchedSide(changed, after, inline) }
  if (!laidOutByPage(before, parent, inline)) return edits
  const isMoved = { left: 'left' in edits, top: 'top' in edits }
  if (!isMoved.left && !isMoved.top) return edits
  const moved = (side: 'left' | 'top', by: number) =>
    px(Math.round((offsetIn(inline, side) + by) * 1000) / 1000)
  return {
    ...edits,
    position: 'relative',
    ...(isMoved.left && { left: moved('left', after.x - before.x) }),
    ...(isMoved.top && { top: moved('top', after.y - before.y) })
  }
}
