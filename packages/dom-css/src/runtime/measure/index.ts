import { serializeHTML } from '#dom-css/export/html'
import type { CSSComputeOptions, DesignDocument, DesignElement, DesignNode } from '#dom-css/types'

import { WRITTEN_ELEMENT_ATTR } from '@kalka/scene-graph'

import { designEmbedSheet } from '../embeds'
import { readElementBoxes } from './boxes'
import { closedContent, openEach } from './closed'
import { addListMarkers } from './markers'
import { readComputedStyle } from './properties'
import { addPseudoElements } from './pseudo'
import { activeStyleRules, ruleDeclarations } from './rules'
import { dropAutoInsets, fillVariables, resolveFontSizes, sizeWithBorders } from './settle'
import type { Stage } from './stage'

const MARK = 'data-kalka-measure'

/** Lays a page out as if nothing were transformed, to read the boxes its layout gives. */
const UNTRANSFORMED_CSS =
  ':not(svg *){transform:none!important;rotate:none!important;scale:none!important;translate:none!important}'

/**
 * Numbers the elements of a document in an attribute, in the order returned. The parser moves
 * elements that are badly nested, a `div` in a `p` for one, so a place in the tree would not do
 * to find them again.
 */
function markElements(document: DesignDocument): DesignElement[] {
  const elements: DesignElement[] = []
  const mark = (node: DesignNode) => {
    if (node.type === 'text') return
    node.attrs[MARK] = String(elements.length)
    elements.push(node)
    node.children.forEach(mark)
  }
  document.children.forEach(mark)
  return elements
}

/** Takes the numbers off again, and pairs each element with the one the page has for it. */
function* renderedElements(
  elements: readonly DesignElement[],
  content: Element
): Generator<[DesignElement, Element]> {
  const rendered = new Map(
    Array.from(content.querySelectorAll(`[${MARK}]`), (it) => [it.getAttribute(MARK), it])
  )
  for (const element of elements) {
    const found = rendered.get(element.attrs[MARK])
    Reflect.deleteProperty(element.attrs, MARK)
    if (found) yield [element, found]
  }
}

/** The style an element ends up with, and what the page's rules declare for it as written. */
function readStyles(
  element: DesignElement,
  rendered: Element,
  {
    view,
    rules,
    options
  }: { view: Window & typeof globalThis; rules: CSSStyleRule[]; options: CSSComputeOptions }
): void {
  const computed = view.getComputedStyle(rendered)
  const style = readComputedStyle(computed, options)
  // What the page does not draw, such as the answer in a closed `<details>`, still computes a
  // `display` of its own. An element with `contents` has no box either, yet what it holds does.
  const undrawn = 'checkVisibility' in rendered && !rendered.checkVisibility()
  if (undrawn && computed.display !== 'contents') style.display = 'none'
  if (computed.position === 'absolute' || computed.position === 'fixed')
    dropAutoInsets(style, rendered)
  element.computedStyle = style
  if (rules.length > 0) {
    const declared = ruleDeclarations(rendered, rules, computed)
    // The element's own style wins, and names what it sets by its shorthands: an inline
    // `border-radius` must not leave a rule's four corners beside it.
    if ('style' in rendered && rendered.style instanceof view.CSSStyleDeclaration)
      for (const property of Array.from(rendered.style)) Reflect.deleteProperty(declared, property)
    if (Object.keys(declared).length > 0)
      element.inlineStyle = { ...declared, ...element.inlineStyle }
  }
  fillVariables(element, computed)
  resolveFontSizes(element, computed)
  if (computed.boxSizing === 'content-box') sizeWithBorders(element, computed)
}

/** Fills in what the page laid out in `content` says about the elements marked in it. */
function readPage(
  elements: readonly DesignElement[],
  content: HTMLElement,
  options: CSSComputeOptions
): void {
  const page = content.ownerDocument
  const view = page.defaultView
  if (!view) throw new TypeError('Browser CSS runtime requires getComputedStyle')
  const root = content.getRootNode()
  const inShadow = root instanceof view.ShadowRoot
  const rules = inShadow || root === page ? activeStyleRules(inShadow ? root : page, view) : []

  const addDrawn = (pairs: Array<[DesignElement, Element]>) => {
    if (inShadow || root === page) {
      pairs.push(...addPseudoElements(pairs, rules, inShadow ? root : page))
      pairs.push(...addListMarkers(pairs, rules))
    }
    for (const [element, rendered] of pairs) readStyles(element, rendered, { view, rules, options })
  }
  const all = [...renderedElements(elements, content)]
  // Only layers tied to their code can show what is closed and hide it again.
  const isWritten = elements.some(({ attrs }) => WRITTEN_ELEMENT_ATTR in attrs)
  const { shown, hidden, owners } = isWritten
    ? closedContent(all)
    : { shown: all, hidden: [], owners: [] }
  addDrawn(shown)

  // Boxes are those before any transform: a layer keeps its transform as CSS, and what is in a
  // scaled one would otherwise be scaled twice.
  const origin = content.getBoundingClientRect()
  const untransformed = page.createElement('style')
  untransformed.textContent = UNTRANSFORMED_CSS
  const readBoxes = (read: () => void) => {
    ;(inShadow ? root : page.head).append(untransformed)
    try {
      read()
    } finally {
      untransformed.remove()
    }
  }
  readBoxes(() => {
    for (const [element, rendered] of shown) readElementBoxes(element, rendered, origin)
  })
  for (const opened of openEach({ shown, hidden, owners })) {
    addDrawn(opened.content)
    readBoxes(() => opened.read(origin))
  }
}

/**
 * A copy of a document with what a browser makes of it: each element's computed style and box,
 * each text's box. With a `viewportWidth` it is read as a whole page, body included, and comes
 * in as an artboard; without one it is a fragment going into a design.
 */
export async function measureDocument(
  page: Document,
  stage: Stage,
  document: DesignDocument,
  { cssText, options }: { cssText: string; options: CSSComputeOptions }
): Promise<DesignDocument> {
  const measured = structuredClone(document)
  const elements = markElements(measured)
  const { viewportWidth: width, windowWidth, container, offline } = options
  const scene = {
    html: serializeHTML(measured),
    cssText: designEmbedSheet(elements) + cssText,
    width: width ?? windowWidth,
    container,
    offline,
    fragment: width === undefined
  }
  return stage(page, scene, (content) => {
    readPage(elements, content, options)
    if (width !== undefined) {
      const { body, defaultView } = content.ownerDocument
      const { height } = content.getBoundingClientRect()
      measured.viewport = {
        width,
        height: Math.max(height, content.scrollHeight),
        bodyStyle: defaultView ? readComputedStyle(defaultView.getComputedStyle(body), options) : {}
      }
    }
    return measured
  })
}
