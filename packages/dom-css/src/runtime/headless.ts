import { parseFragment, type DefaultTreeAdapterTypes } from 'parse5'

import { serializeHTML } from '../export/html'
import { parseStyleAttribute } from '../import/style-attribute'
import type { CSSRuntime, DesignElement, DesignNode } from '../types'
import { computeHeadlessStyles } from './headless-css'
import { isSafeAttribute, UNSAFE_OR_HIDDEN_TAGS } from './sanitize'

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
    read.push(element)
  }
  return read
}

/** The runtime for the CLI, the MCP server and tests, where no browser lays anything out. */
export function createHeadlessCSSRuntime(): CSSRuntime {
  return {
    kind: 'headless',
    parseHTML: (html) => ({
      type: 'document',
      children: readNodes(parseFragment(html).childNodes)
    }),
    serializeHTML: (document) => serializeHTML(document),
    computeStyles: async (document, cssText) => computeHeadlessStyles(document, cssText)
  }
}
