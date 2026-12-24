import { parseFragment, serializeOuter, type DefaultTreeAdapterTypes } from 'parse5'

import { parseStyleAttribute } from '../import/style-attribute'
import type { CSSRuntime, DesignElement, DesignNode } from '../types'
import { computeHeadlessStyles } from './headless-css'
import { isSafeAttribute, UNSAFE_OR_HIDDEN_TAGS } from './sanitize'

/** Marks what a page starts with closed: a dialog, and all of an answer but the question. */
function markClosed({ tagName, attrs, children }: DesignElement): void {
  if (tagName !== 'details' || 'open' in attrs) return
  const question = children.find((child) => child.type === 'element' && child.tagName === 'summary')
  for (const child of children) if (child !== question) child.isClosed = true
}

const startsClosed = ({ tagName, attrs }: DesignElement): boolean =>
  (tagName === 'dialog' && !('open' in attrs)) || 'popover' in attrs

/** An inline SVG as a file. */
function svgFile(svg: DefaultTreeAdapterTypes.Element): string {
  const markup = serializeOuter(svg)
  return /^<svg[^>]*\sxmlns=/.test(markup)
    ? markup
    : markup.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
}

/** parse5's nodes as design nodes, without scripts, comments, and the blanks between tags. */
function readNodes(nodes: readonly DefaultTreeAdapterTypes.ChildNode[]): DesignNode[] {
  const read: DesignNode[] = []
  for (const node of nodes) {
    if (node.nodeName === '#text' && 'value' in node) {
      if (node.value.trim() !== '') read.push({ type: 'text', text: node.value })
      continue
    }
    if (!('tagName' in node)) continue
    const tagName = node.tagName.toLowerCase()
    if (UNSAFE_OR_HIDDEN_TAGS.has(tagName)) continue
    const attrs: DesignElement['attrs'] = {}
    for (const { name, value } of node.attrs) if (isSafeAttribute(name, value)) attrs[name] = value
    const element: DesignElement = {
      type: 'element',
      tagName,
      attrs,
      children: readNodes(node.childNodes)
    }
    const inlineStyle = parseStyleAttribute(attrs.style)
    if (inlineStyle) element.inlineStyle = inlineStyle
    if (tagName === 'svg') element.drawnSVG = svgFile(node)
    if (startsClosed(element)) element.isClosed = true
    markClosed(element)
    read.push(element)
  }
  return read
}

/** The runtime for the CLI, the MCP server and tests, where no browser lays anything out. */
export function createHeadlessCSSRuntime(): CSSRuntime {
  return {
    parseHTML: (html) => ({
      type: 'document',
      children: readNodes(parseFragment(html).childNodes)
    }),
    computeStyles: async (document, cssText, { viewportWidth, windowWidth } = {}) =>
      computeHeadlessStyles(document, cssText, viewportWidth ?? windowWidth)
  }
}
