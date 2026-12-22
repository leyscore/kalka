import { WRITTEN_ELEMENT_ATTR } from '@kalka/scene-graph'

import { serializeHTML } from '../export/html'
import { parseStyleDeclarations } from '../import/declarations'
import type { CSSRuntime, DesignElement, DesignNode } from '../types'
import { EMBED_TAGS, heldTag, isLoadingAttribute } from './embeds'
import { measureDocument } from './measure'
import { inFrame, inShadowRoot } from './measure/stage'
import { isSafeAttribute, UNSAFE_OR_HIDDEN_TAGS } from './sanitize'

export interface BrowserCSSRuntimeOptions {
  /** The page to work in, when it is not the current one. */
  document?: Document
  /**
   * Where content is laid out to be measured. A shadow root is lighter; an iframe gives it a
   * viewport and a body of its own, as a whole page needs.
   */
  sandbox?: 'shadow-root' | 'iframe'
}

const STAGES = { 'shadow-root': inShadowRoot, iframe: inFrame }

/** The page given, or the current one; `caller` is who needs it, for the error without either. */
export function requirePage(given: Document | undefined, caller: string): Document {
  if (given) return given
  if (typeof document === 'undefined') throw new TypeError(`${caller} a DOM document`)
  return document
}

/** Parses in a document of its own, where nothing loads or runs. */
export function parseInert(page: Document, html: string, caller: string): Document {
  const Parser = page.defaultView?.DOMParser
  if (!Parser) throw new TypeError(`${caller} DOMParser`)
  return new Parser().parseFromString(html, 'text/html')
}

function readAttributes({ attributes }: Element, isEmbed: boolean): DesignElement['attrs'] {
  const safe = Array.from(attributes).filter(
    ({ name, value }) => isSafeAttribute(name, value) && !(isEmbed && isLoadingAttribute(name))
  )
  return Object.fromEntries(safe.map(({ name, value }) => [name, value]))
}

const isElement = (node: Node): node is Element => node.nodeType === node.ELEMENT_NODE

/** DOM nodes as design nodes, without comments, scripts, and elements that draw nothing. */
function readNodes(nodes: Iterable<Node>): DesignNode[] {
  const read: DesignNode[] = []
  for (const node of nodes) {
    if (node.nodeType === node.TEXT_NODE && node.nodeValue)
      read.push({ type: 'text', text: node.nodeValue })
    if (!isElement(node)) continue
    const tagName = node.tagName.toLowerCase()
    // Only a page kept as it was written draws the room of what it embeds.
    const isEmbed = EMBED_TAGS.has(tagName) && node.hasAttribute(WRITTEN_ELEMENT_ATTR)
    if (UNSAFE_OR_HIDDEN_TAGS.has(tagName) && !isEmbed) continue
    // Read as written, since `element.style` gives nothing for a shorthand with a variable in it:
    // the paint of `background: var(--glass)` would be lost.
    const style = parseStyleDeclarations(node.getAttribute('style') ?? undefined)
    read.push({
      type: 'element',
      tagName: isEmbed ? heldTag(tagName) : tagName,
      attrs: readAttributes(node, isEmbed),
      children: isEmbed ? [] : readNodes(node.childNodes),
      inlineStyle: Object.keys(style).length > 0 ? style : undefined
    })
  }
  return read
}

const RUNTIME = 'Browser CSS runtime requires'

/** The runtime that has a browser parse, style and lay content out, on a page of the app. */
export function createBrowserCSSRuntime({
  document: given,
  sandbox = 'shadow-root'
}: BrowserCSSRuntimeOptions = {}): CSSRuntime {
  const page = requirePage(given, RUNTIME)
  return {
    kind: 'browser',
    parseHTML: (html) => ({
      type: 'document',
      children: readNodes(parseInert(page, html, RUNTIME).body.childNodes)
    }),
    serializeHTML,
    computeStyles: (document, cssText = '', options = {}) =>
      measureDocument(page, STAGES[sandbox], document, { cssText, options })
  }
}
