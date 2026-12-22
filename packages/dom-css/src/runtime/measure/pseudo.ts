import type { DesignElement } from '#dom-css/types'

import { ruleDeclarations } from './rules'

/**
 * What a page draws with `::before` and `::after`, as elements: a layer has no pseudo-elements,
 * so a check mark, a separator or a drawn overlay becomes a layer of its own.
 */

const PSEUDOS = ['before', 'after'] as const
const HIDDEN_ATTRIBUTE = { before: 'data-kalka-no-before', after: 'data-kalka-no-after' }
const HIDDEN_CSS = PSEUDOS.map(
  (pseudo) => `[${HIDDEN_ATTRIBUTE[pseudo]}]::${pseudo}{content:none!important}`
).join('')

const STRING = /"((?:\\.|[^"\\])*)"/
const CONTENT = new RegExp(`^(?:\\s*(?:${STRING.source}|attr\\(\\s*([\\w-]+)\\s*\\)))+\\s*$`)
const PART = new RegExp(`${STRING.source}|attr\\(\\s*([\\w-]+)\\s*\\)`, 'g')

/** The text a computed `content` draws; null for none, and for counters, quotes and images. */
export function pseudoText(content: string, element: Pick<Element, 'getAttribute'>): string | null {
  if (!CONTENT.test(content)) return null
  return [...content.matchAll(PART)]
    .map(([, text, attribute]) =>
      attribute ? (element.getAttribute(attribute) ?? '') : text.replace(/\\(["\\])/g, '$1')
    )
    .join('')
}

/** Elements that draw themselves, with no pseudo-elements. */
const REPLACED = 'img, input, textarea, select, video, canvas, svg, svg *, br, hr'

/** A selector that counts or steps over siblings, which one more element can change. */
const COUNTS_SIBLINGS = /[+~]|:(?:first|last|only|nth|empty)/

/** The rules of `rules` that one more child could change. */
export function siblingRules(rules: readonly CSSStyleRule[]): string[] {
  return rules.map((rule) => rule.selectorText).filter((text) => COUNTS_SIBLINGS.test(text))
}

/** The rules that count siblings and match each child of an element. */
export function siblingMatches(element: Element, rules: readonly string[]): string {
  return Array.from(element.children)
    .filter((child) => child.localName !== PSEUDO_TAG)
    .map((child) => rules.map((selector) => (child.matches(selector) ? 1 : 0)).join(''))
    .join('|')
}

/** The rendered element's own tag, so the page's rules for `span` leave it alone. */
export const PSEUDO_TAG = 'kalka-pseudo'

export function selectorIsKnown(root: Element, selector: string): boolean {
  try {
    root.matches(selector)
    return true
  } catch {
    return false
  }
}

/**
 * Writes the pseudo-elements of rendered `elements` into the page and the design document, each
 * as an element, and hides the originals. Returns the elements added, as pairs of the two.
 */
export function addPseudoElements(
  elements: ReadonlyArray<[DesignElement, Element]>,
  rules: readonly CSSStyleRule[],
  root: Document | ShadowRoot
): Array<[DesignElement, Element]> {
  const added: Array<[DesignElement, Element]> = []
  if (!rules.some((rule) => /::?(?:before|after)/i.test(rule.selectorText))) return added
  const counting = siblingRules(rules)
  for (const [design, element] of elements) {
    const view = element.ownerDocument.defaultView
    if (!view || element.matches(REPLACED)) continue
    const known = counting.filter((selector) => selectorIsKnown(element, selector))
    for (const pseudo of PSEUDOS) {
      const computed = view.getComputedStyle(element, `::${pseudo}`)
      const text = pseudoText(computed.content, element)
      if (text === null || computed.display === 'none') continue
      const { content: _content, ...style } = ruleDeclarations(element, rules, computed, pseudo)
      const drawn = element.ownerDocument.createElement(PSEUDO_TAG)
      drawn.textContent = text
      for (const [property, value] of Object.entries(style))
        drawn.style.setProperty(property, value)
      const before = siblingMatches(element, known)
      if (pseudo === 'before') element.prepend(drawn)
      else element.append(drawn)
      const box = drawn.getBoundingClientRect()
      const empty = text.trim() === '' && (box.width === 0 || box.height === 0)
      if (empty || siblingMatches(element, known) !== before) {
        drawn.remove()
        continue
      }
      element.setAttribute(HIDDEN_ATTRIBUTE[pseudo], '')
      const layer: DesignElement = {
        type: 'element',
        tagName: 'span',
        attrs: {},
        inlineStyle: style,
        children: text ? [{ type: 'text', text }] : []
      }
      if (pseudo === 'before') design.children.unshift(layer)
      else design.children.push(layer)
      added.push([layer, drawn])
    }
  }
  // Not `instanceof Document`: a page measured in a frame has its frame's own.
  const page = 'head' in root ? root : root.ownerDocument
  const hidden = page.createElement('style')
  hidden.textContent = HIDDEN_CSS
  ;('head' in root ? root.head : root).append(hidden)
  return added
}
