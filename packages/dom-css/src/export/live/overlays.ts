import type { DesignElement, DesignNode, DesignStyleDeclaration } from '#dom-css/types'

import type { OverlayPositionType, Vector } from '@kalka/scene-graph'

/** What a click on a layer, or the pointer over it, does to an overlay. */
export interface OverlayOpener {
  /** The `id` of the overlay. */
  overlay: string
  action: 'toggle' | 'hide'
  on: 'click' | 'hover'
  /** Where it opens from the corner of the layer, or under it; null when it has its own place. */
  offset: Vector | 'below' | null
}

/** How an overlay lies over the page. */
export interface OverlayPlace {
  position: OverlayPositionType
  /** The color over the page behind it. */
  background: string | null
  closesOnClickOutside: boolean
}

/** Tags of what already does something when it is clicked. */
const CLICKABLE_TAGS = new Set(['a', 'button', 'input', 'textarea', 'select'])

const holdsClickable = ({ children }: DesignElement): boolean =>
  children.some(
    (child) =>
      child.type === 'element' && (CLICKABLE_TAGS.has(child.tagName) || holdsClickable(child))
  )

function asOpener(element: DesignElement, opener: OverlayOpener): DesignElement {
  const { overlay, action, on, offset } = opener
  const attrs: Record<string, string> = { ...element.attrs }
  if (offset) attrs['data-offset'] = offset === 'below' ? offset : `${offset.x} ${offset.y}`
  const inlineStyle = { cursor: 'pointer', ...element.inlineStyle }
  const canBeButton = element.tagName === 'button' || !CLICKABLE_TAGS.has(element.tagName)
  const isButton = canBeButton && !holdsClickable(element)
  if (isButton) attrs.type = 'button'
  else if (canBeButton) Object.assign(attrs, { role: 'button', tabindex: '0' })
  if (isButton && on === 'click') {
    // The browser opens it, and closes it again, without a script.
    attrs.popovertarget = overlay
    if (action === 'hide') attrs.popovertargetaction = action
  } else {
    attrs['data-opens'] = overlay
    // Once the pointer has opened it, a click must not close it again.
    if (on === 'hover') Object.assign(attrs, { 'data-opens-on': on, 'data-opens-action': 'show' })
    else if (action === 'hide') attrs['data-opens-action'] = action
  }
  return { ...element, tagName: isButton ? 'button' : element.tagName, attrs, inlineStyle }
}

/** Has the layers of a screen open and close overlays, as `openers` says by the layer's id. */
export function withOpeners(
  node: DesignNode,
  openers: ReadonlyMap<string, OverlayOpener>
): DesignNode {
  if (node.type === 'text') return node
  const inside = {
    ...node,
    children: node.children.map((child) => withOpeners(child, openers))
  }
  const opener = openers.get(node.sourceSceneNodeId ?? '')
  return opener ? asOpener(inside, opener) : inside
}

/** Where each position is in the window, `margin: auto` taking the sides that are both zero. */
const INSETS: Record<OverlayPositionType, string> = {
  CENTER: '0',
  TOP_LEFT: '0 auto auto 0',
  TOP_CENTER: '0 0 auto 0',
  TOP_RIGHT: '0 0 auto auto',
  BOTTOM_LEFT: 'auto auto 0 0',
  BOTTOM_CENTER: 'auto 0 0 0',
  BOTTOM_RIGHT: 'auto 0 0 auto',
  // The script moves it to what opened it.
  MANUAL: '0'
}

/** Undoes the look of a popover, and lets what is in it be as large as it is drawn. */
const POPOVER_RESET: DesignStyleDeclaration = {
  width: 'fit-content',
  height: 'fit-content',
  padding: '0',
  border: 'none',
  background: 'none',
  color: 'inherit',
  overflow: 'visible'
}

/** A frame that opens over a page, as a popover for the end of it. */
export function overlayElement(
  id: string,
  frame: DesignNode,
  { position, background, closesOnClickOutside }: OverlayPlace
): DesignElement {
  return {
    type: 'element',
    tagName: 'div',
    attrs: { id, popover: closesOnClickOutside ? 'auto' : 'manual' },
    inlineStyle: {
      ...POPOVER_RESET,
      position: 'fixed',
      inset: INSETS[position],
      margin: position === 'CENTER' || position === 'MANUAL' ? 'auto' : '0 auto'
    },
    stateStyles: background ? [{ selector: '&::backdrop', style: { background } }] : [],
    children: [frame]
  }
}
