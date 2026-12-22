import type { DesignElement } from '#dom-css/types'

import { PSEUDO_TAG, selectorIsKnown, siblingMatches, siblingRules } from './pseudo'

/**
 * The bullets and numbers a page draws beside its list items, as elements: a layer has no
 * markers, so each becomes a text layer of its own.
 */

const BULLETS: Partial<Record<string, string>> = { disc: '•', circle: '◦', square: '▪' }

/** The space a browser leaves between a marker and its item, as a share of the font size. */
const BULLET_GAP = 0.5
const NUMBER_GAP = 0.25

/** The number of an item in its list, from the list's `start` and the items' own `value`. */
function itemNumber(item: Element): number {
  const list = item.parentElement
  let number = Number.parseInt(list?.getAttribute('start') ?? '1', 10) || 0
  for (const sibling of Array.from(list?.children ?? [])) {
    if (sibling.localName !== 'li') continue
    const own = Number.parseInt(sibling.getAttribute('value') ?? '', 10)
    if (!Number.isNaN(own)) number = own
    if (sibling === item) return number
    number++
  }
  return number
}

/** The text of an item's marker; null for none and for kinds that are not drawn here. */
function markerText(item: Element, type: string): string | null {
  const bullet = BULLETS[type]
  if (bullet) return bullet
  if (type === 'decimal') return `${itemNumber(item)}.`
  if (type === 'decimal-leading-zero') return `${String(itemNumber(item)).padStart(2, '0')}.`
  return null
}

/** Adds the markers of rendered `elements` to the page and the design document, as pairs. */
export function addListMarkers(
  elements: ReadonlyArray<[DesignElement, Element]>,
  rules: readonly CSSStyleRule[]
): Array<[DesignElement, Element]> {
  const added: Array<[DesignElement, Element]> = []
  const counting = siblingRules(rules)
  for (const [design, element] of elements) {
    const view = element.ownerDocument.defaultView
    if (!view) continue
    const computed = view.getComputedStyle(element)
    if (computed.display !== 'list-item' || computed.listStyleImage !== 'none') continue
    const type = computed.listStyleType
    const text = markerText(element, type)
    if (text === null) continue
    const marker = view.getComputedStyle(element, '::marker')
    const gap = Number.parseFloat(computed.fontSize) * (BULLETS[type] ? BULLET_GAP : NUMBER_GAP)
    const style: Record<string, string> = {
      color: marker.color,
      'font-weight': marker.fontWeight,
      'white-space': 'nowrap',
      'font-variant-numeric': 'tabular-nums'
    }
    const drawn = element.ownerDocument.createElement(PSEUDO_TAG)
    drawn.textContent = text
    const known = counting.filter((selector) => selectorIsKnown(element, selector))
    const before = siblingMatches(element, known)
    for (const [property, value] of Object.entries(style)) drawn.style.setProperty(property, value)
    element.prepend(drawn)
    if (computed.listStylePosition === 'inside') style['margin-right'] = `${gap}px`
    else {
      style['margin-left'] = `${-(drawn.getBoundingClientRect().width + gap)}px`
      style.position = 'absolute'
    }
    for (const [property, value] of Object.entries(style)) drawn.style.setProperty(property, value)
    if (siblingMatches(element, known) !== before) {
      drawn.remove()
      continue
    }
    const layer: DesignElement = {
      type: 'element',
      tagName: 'span',
      attrs: {},
      inlineStyle: style,
      children: [{ type: 'text', text }]
    }
    design.children.unshift(layer)
    added.push([layer, drawn])
  }
  return added
}
