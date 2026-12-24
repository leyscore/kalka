import type { SceneNode } from '@kalka/scene-graph'
import { mergedStyle, pickStyle } from '@kalka/scene-graph/css-model'

import type { DesignElement, DesignNode, DesignStyleDeclaration, LayoutBox } from '../types'
import { isOneLine, roomyWidth } from './text-box'

/**
 * Import from a measured render: where a browser laid each element out is known, so layers the
 * layer model cannot lay out the same way (block flow, grids, flex children with margins) are
 * placed where the browser put them, and flex containers it can express stay auto layout.
 */

/** How a parent places a child: by its own auto layout, or at the box the browser measured. */
export interface Placement {
  parentBox: LayoutBox
  byMeasure: boolean
}

const ZERO = /^(?:0|0px|auto)?$/

export function hasMargins(element: DesignElement): boolean {
  const style = mergedStyle(element)
  return ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'].some(
    (side) => !ZERO.test(pickStyle(style, side) ?? '')
  )
}

export function isOutOfFlow(element: DesignElement): boolean {
  const position = pickStyle(mergedStyle(element), 'position')
  return position === 'absolute' || position === 'fixed'
}

/** Whether an element takes no room and draws nothing. */
export function isNotRendered(node: DesignNode): boolean {
  if (node.type === 'text') return false
  return styleOf(node, 'display') === 'none'
}

/**
 * Whether a flex container's children land where auto layout would put them: the model has
 * no margins, so a child with margins is placed by measure instead, and with it its siblings.
 */
export function keepsAutoLayout(node: SceneNode, element: DesignElement): boolean {
  if (node.layoutMode === 'NONE') return false
  if (!element.layoutBox && node.writtenElement === null) return true
  return element.children.every(
    (child) => child.type === 'text' || isOutOfFlow(child) || !hasMargins(child)
  )
}

/** How a container places one of its children. */
export function placementOf(
  parent: SceneNode,
  parentBox: LayoutBox | undefined,
  child: DesignNode
): Placement | undefined {
  if (!parentBox) return undefined
  const byMeasure = parent.layoutMode === 'NONE' || (child.type === 'element' && isOutOfFlow(child))
  return { parentBox, byMeasure }
}

/**
 * Gives a layer its auto layout places the place the browser laid it out at, which it has until
 * that layout runs. A page kept as its code runs none: the canvas reads its places once it shows
 * it, which may be long after something else asks for them.
 */
export function placeInFlow(node: SceneNode, box: LayoutBox, { parentBox }: Placement): void {
  node.x = box.x - parentBox.x
  node.y = box.y - parentBox.y
  if (node.type !== 'TEXT') return
  // Its box may be its words' alone, which the layer's lines go around.
  node.y += (box.height - node.height) / 2
  const spare = node.width - box.width
  if (node.textAlignHorizontal === 'CENTER') node.x -= spare / 2
  if (node.textAlignHorizontal === 'RIGHT') node.x -= spare
}

/** Puts a layer at the box the browser measured, at that size. */
export function placeAtMeasure(node: SceneNode, box: LayoutBox, placement: Placement): void {
  node.x = box.x - placement.parentBox.x
  node.y = box.y - placement.parentBox.y
  if (node.type === 'TEXT') {
    const oneLine = isOneLine(node, box.height)
    // Loose text on one line takes the width of its words, so a font's slightly wider metrics
    // cannot push its last word onto a line of its own.
    if (oneLine && node.textAutoResize === 'WIDTH_AND_HEIGHT') {
      node.height = box.height
      return
    }
    // A block's text wraps where the browser wrapped it. One line gets a little more room, as
    // that is all that keeps its last word from wrapping.
    node.width = roomyWidth(oneLine ? box.width * 1.01 : box.width)
    // That room goes where the words leave it, so they stay where the browser drew them.
    const added = node.width - box.width
    if (node.textAlignHorizontal === 'CENTER') node.x -= added / 2
    if (node.textAlignHorizontal === 'RIGHT') node.x -= added
    node.height = box.height
    node.textAutoResize = 'HEIGHT'
    return
  }
  node.width = Math.max(box.width, 0.01)
  node.height = Math.max(box.height, 0.01)
  if (node.layoutMode !== 'NONE') {
    node.primaryAxisSizing = 'FIXED'
    node.counterAxisSizing = 'FIXED'
  }
}

/** What text takes from the element around it: how its words look, nothing of the element's box. */
const TEXT_PROPERTIES = [
  ...['family', 'size', 'style', 'weight'].map((trait) => `font-${trait}`),
  ...['align', 'decoration-line', 'shadow', 'transform'].map((trait) => `text-${trait}`),
  'color',
  'direction',
  'letter-spacing',
  'line-height',
  'white-space'
]

/**
 * Whether text keeps its spaces where it is written, as code and tag lists set in `pre` do: a
 * space at the end of a word there is drawn and takes room, so it stays in the text.
 */
export function keepsSpaces(style: DesignStyleDeclaration): boolean {
  const value = pickStyle(style, 'white-space')
  return value === 'pre' || value === 'pre-wrap' || value === 'break-spaces'
}

/** Loose text as the browser draws it: its ends trimmed, unless its spaces are kept. */
export function looseText(text: string, style: DesignStyleDeclaration): string {
  return keepsSpaces(style) ? text : text.trim()
}

/** Whether a line of text sits away from the start of the box it is written in. */
export function alignsAwayFromStart(style: DesignStyleDeclaration): boolean {
  const align = pickStyle(style, 'text-align')
  return align === 'center' || align === 'right' || align === 'end' || align === '-webkit-center'
}

export function inheritedTextStyle(style: DesignStyleDeclaration): DesignStyleDeclaration {
  return Object.fromEntries(
    TEXT_PROPERTIES.flatMap((property) => {
      const value = pickStyle(style, property)
      return value === undefined ? [] : [[property, value]]
    })
  )
}

function zIndexOf(node: DesignNode): number {
  if (node.type === 'text') return 0
  const value = Number.parseInt(styleOf(node, 'z-index') ?? '', 10)
  return Number.isFinite(value) ? value : 0
}

function leavesFlow(node: DesignNode): boolean {
  if (node.type === 'text') return false
  const position = styleOf(node, 'position')
  return position === 'absolute' || position === 'fixed'
}

/**
 * One property of an element as `mergedStyle` gives it, read without building the merged
 * record: paint order asks every box of a subtree at each level above it, which made that
 * record a third of the time HTML took to become layers.
 */
export function styleOf(node: DesignElement, property: string): string | undefined {
  const { computedStyle } = node
  if (computedStyle && property in computedStyle) return pickStyle(computedStyle, property)
  return pickStyle(node.inlineStyle, property)
}

/** The z-index a box stacks by, or null for one the page stacks where it is written. */
function stackLevel(node: DesignNode): number | null {
  if (node.type === 'text') return null
  const position = styleOf(node, 'position')
  if (position === undefined || position === 'static') return null
  const value = Number.parseInt(styleOf(node, 'z-index') ?? '', 10)
  return Number.isFinite(value) ? value : null
}

/** Whether a box keeps what is in it together when the page stacks: nothing in it gets out. */
function stacksItsOwn(node: DesignNode): boolean {
  if (node.type === 'text') return true
  if (stackLevel(node) !== null) return true
  const set = (property: string, plain: string) => (styleOf(node, property) ?? plain) !== plain
  return (
    Number.parseFloat(styleOf(node, 'opacity') ?? '1') < 1 ||
    set('transform', 'none') ||
    set('filter', 'none') ||
    set('isolation', 'auto') ||
    set('mix-blend-mode', 'normal')
  )
}

/**
 * The highest z-index among what a box holds and does not keep to itself: a page paints those
 * boxes over a later box with a lower z-index, though they sit inside an earlier one.
 */
function reach(node: DesignNode): number {
  if (node.type === 'text' || stacksItsOwn(node)) return 0
  let highest = 0
  for (const child of node.children) {
    if (isNotRendered(child)) continue
    highest = Math.max(highest, stackLevel(child) ?? 0, reach(child))
  }
  return highest
}

/** Just under what stacks where it is written, and over every negative z-index. */
const UNDER_THE_FLOW = -0.5

/**
 * Children in the order they paint: by z-index, lowest first, and in document order among
 * equals, as layers paint in their order. Where the parent lays its children out, the ones in
 * the flow keep their document order, since moving one would move what follows it. A layer
 * holds its children, so a box taken out of the flow goes under its siblings when one of them
 * holds a box the page paints over it: a hero's drawn background under the hero's text.
 */
export function paintOrder(children: readonly DesignNode[], flows = false): DesignNode[] {
  const over = Math.max(0, ...children.map(reach))
  const rank = (node: DesignNode) => {
    if (flows && !leavesFlow(node)) return 0
    const level = zIndexOf(node)
    return leavesFlow(node) && level > 0 && over > level ? UNDER_THE_FLOW : level
  }
  return [...children].sort((a, b) => rank(a) - rank(b))
}

/**
 * The turn of a `transform` that only rotates, plus a `rotate`, in degrees as the layer's `rotation` holds them,
 * which the projection writes back as `rotate()`. Null for no transform, or one that also
 * scales or skews.
 */
export function rotationFromTransform(
  transform: string | undefined,
  rotate?: string
): number | null {
  const own = /^(-?[\d.]+)deg$/.exec(rotate?.trim() ?? '')
  const turn = own ? Number.parseFloat(own[1]) : 0
  const match = /^matrix\(([^)]+)\)$/.exec(transform?.trim() ?? '')
  let degrees = turn
  if (match) {
    const [a, b, c, d] = match[1].split(',').map((part) => Number.parseFloat(part))
    if ([a, b, c, d].some((part) => !Number.isFinite(part))) return null
    const scale = Math.hypot(a, b)
    if (Math.abs(scale - 1) > 0.02 || Math.abs(a - d) > 0.02 || Math.abs(b + c) > 0.02) return null
    degrees += (Math.atan2(b, a) * 180) / Math.PI
  }
  return Math.abs(degrees) < 0.05 ? null : degrees
}
