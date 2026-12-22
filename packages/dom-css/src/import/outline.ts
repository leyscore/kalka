import type { SceneNode } from '@kalka/scene-graph'
import { mergedStyle } from '@kalka/scene-graph/css-model'

import type { DesignElement, DesignNode } from '../types'
import { authoredLayerName } from './html-element'
import { hasMargins, isNotRendered, isOutOfFlow, styleOf } from './measured'
import { paintsBox } from './phrasing'

/** Pages written in steps: a frame of empty, named placeholders first, then each section. */

/**
 * A page's outline, still to be written: blocks stacked in a plain box, all of them empty and
 * some with no height yet. As a column that hugs them, each one filled pushes the next down, as
 * on the page, where measured places would have them overlap.
 */
export function isOutline(element: DesignElement): boolean {
  if (!element.layoutBox || styleOf(element, 'display') !== 'block') return false
  const blocks = element.children.filter(
    (child) => !isNotRendered(child) && (child.type === 'element' || child.text.trim() !== '')
  )
  const empty = (child: DesignNode): child is DesignElement =>
    child.type === 'element' &&
    child.children.length === 0 &&
    !child.drawnSVG &&
    styleOf(child, 'display') === 'block' &&
    !isOutOfFlow(child) &&
    !hasMargins(child)
  return blocks.every(empty) && blocks.some((child) => child.layoutBox?.height === 0)
}

/** An empty, named box that paints nothing: the place of a section still to be written. */
function isPlaceholder(node: DesignNode): boolean {
  return (
    node.type === 'element' &&
    node.children.length === 0 &&
    (!!authoredLayerName(node) || !!node.attrs.id) &&
    !paintsBox(mergedStyle(node))
  )
}

function holdsPlaceholder(element: DesignElement): boolean {
  return element.children.some(
    (child) => isPlaceholder(child) || (child.type === 'element' && holdsPlaceholder(child))
  )
}

/** What makes an element as tall as something else than its content. */
const HEIGHT_PROPERTY = /^(?:height|block-size|aspect-ratio|flex|flex-grow|flex-basis)$/

/**
 * Whether an element is as tall as the sections still to be written in it. It follows them, where
 * the height it was measured at would cut a section taller than its placeholder.
 */
export function growsAsFilled(element: DesignElement, parent: SceneNode | undefined): boolean {
  return (
    parent?.layoutMode !== 'HORIZONTAL' &&
    !isOutOfFlow(element) &&
    !Object.keys(element.inlineStyle ?? {}).some((property) => HEIGHT_PROPERTY.test(property)) &&
    holdsPlaceholder(element)
  )
}
