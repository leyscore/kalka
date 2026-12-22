import type { SceneNode } from '@kalka/scene-graph'
import { mergedStyle, pickStyle } from '@kalka/scene-graph/css-model'

import type { DesignElement, DesignNode, DesignStyleDeclaration } from '../types'
import { isOutOfFlow } from './measured'

/**
 * Sizes for an import no browser measured, as outside the app: a layout still to come gives each
 * layer its place, so it has to be told what follows its content and what fills its parent.
 */

const FLOWS = /^(?:block|list-item|flow-root|grid)$/
const INLINE = /^inline|^table|^contents$/

const INLINE_TAGS = new Set(
  'a abbr b button cite code em i input kbd label mark q s select small span strong sub sup textarea u'.split(
    ' '
  )
)

/** The display an element has, or that its tag gives it when no style says. */
function displayOf({ tagName }: DesignElement, style: DesignStyleDeclaration): string {
  const display = pickStyle(style, 'display')
  return display || (INLINE_TAGS.has(tagName.toLowerCase()) ? 'inline-block' : 'block')
}

const isSized = (style: DesignStyleDeclaration, axis: 'width' | 'height') =>
  !/^(?:auto|fit-content|max-content|min-content)?$/.test(pickStyle(style, axis) ?? '')

const isBlockBox = (element: DesignElement, display: string) =>
  !INLINE.test(display) && !isOutOfFlow(element)

const isInFlow = (child: DesignNode) => child.type === 'text' || !isOutOfFlow(child)

/** How a box that lays nothing out itself has its content: words in a row, blocks in a column. */
function flowOf(element: DesignElement, display: string): SceneNode['layoutMode'] {
  const content = element.children.filter(isInFlow)
  if (content.length === 0 || !(FLOWS.test(display) || INLINE.test(display))) return 'NONE'
  const isInline = (child: DesignNode) =>
    child.type === 'text' || INLINE.test(displayOf(child, mergedStyle(child)))
  return content.every(isInline) ? 'HORIZONTAL' : 'VERTICAL'
}

/** The size of an inline SVG, as a browser finds it. */
function drawingSize({ attrs }: DesignElement, style: DesignStyleDeclaration) {
  const [, , boxWidth = 0, boxHeight = 0] = ('viewBox' in attrs ? attrs.viewBox : '')
    .split(/[\s,]+/)
    .map(Number)
  const given = (axis: 'width' | 'height') => {
    const size = isSized(style, axis) ? pickStyle(style, axis) : attrs[axis]
    return size && !size.endsWith('%') ? Number.parseFloat(size) || undefined : undefined
  }
  const [width, height] = [given('width'), given('height')]
  const ratio = boxWidth > 0 && boxHeight > 0 ? boxWidth / boxHeight : 2
  return {
    width: width ?? (height === undefined ? 300 : height * ratio),
    height: height ?? (width ?? 300) / ratio
  }
}

/**
 * Has a frame that states no size follow its content, or its parent's width as a block does, and
 * stack its blocks: at the size every new frame has, what is in it would lie on top of the rest.
 */
export function sizeUnmeasured(
  frame: SceneNode,
  { element, style }: { element: DesignElement; style: DesignStyleDeclaration },
  parent: SceneNode | undefined
): void {
  if (element.tagName === 'svg') {
    Object.assign(frame, drawingSize(element, style))
    return
  }
  // A page kept as its code is laid out from that code, not from its layers.
  if (frame.writtenElement !== null) return
  const display = displayOf(element, style)
  // In a box of a size of its own, one child has nothing to lie over.
  const fixed = isSized(style, 'width') && isSized(style, 'height')
  if (frame.layoutMode === 'NONE' && !(fixed && element.children.filter(isInFlow).length < 2))
    frame.layoutMode = flowOf(element, display)
  if (frame.layoutMode === 'NONE') return
  const column = frame.layoutMode === 'VERTICAL'
  if (!isSized(style, 'height') && frame.layoutGrow === 0)
    frame[column ? 'primaryAxisSizing' : 'counterAxisSizing'] = 'HUG'
  if (isSized(style, 'width')) return
  const isBlock = isBlockBox(element, display)
  if (isBlock && parent?.layoutMode === 'VERTICAL') frame.layoutAlignSelf = 'STRETCH'
  else frame[column ? 'counterAxisSizing' : 'primaryAxisSizing'] = 'HUG'
}

/** Makes the frame of a page's own element as wide as the window, as a block with no width is. */
export function fillWindow(frame: SceneNode, element: DesignElement, width: number): void {
  const style = mergedStyle(element)
  if (frame.type === 'TEXT' || isSized(style, 'width')) return
  if (!isBlockBox(element, displayOf(element, style))) return
  frame.width = width
  if (frame.layoutMode === 'NONE') return
  frame[frame.layoutMode === 'VERTICAL' ? 'counterAxisSizing' : 'primaryAxisSizing'] = 'FIXED'
}
