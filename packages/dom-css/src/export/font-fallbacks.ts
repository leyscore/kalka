import { uniq } from 'es-toolkit/array'

import type { DesignNode, DesignStyleDeclaration } from '../types'

/** Families that stand for a kind of font. They are keywords, and quotes would make them names. */
const GENERIC_FAMILY =
  /^(?:serif|sans-serif|monospace|cursive|fantasy|system-ui|math|emoji|fangsong|ui-[a-z-]+)$/

function withFallbacks(
  style: DesignStyleDeclaration | undefined,
  fallbacks: readonly string[]
): DesignStyleDeclaration | undefined {
  if (!style?.['font-family']) return style
  const named = style['font-family']
    .split(',')
    .map((family) => family.trim().replace(/^(["'])(.*)\1$/, '$2'))
  const families = uniq([...named, ...fallbacks])
  const written = families.map((it) => (GENERIC_FAMILY.test(it) ? it : JSON.stringify(it)))
  return { ...style, 'font-family': written.join(', ') }
}

/** Lists the fallbacks after the fonts a text and each of its runs name. */
export function withFontFallbacks<Node extends DesignNode>(
  node: Node,
  fallbacks: readonly string[]
): Node {
  if (node.type === 'text' || fallbacks.length === 0) return node
  return {
    ...node,
    inlineStyle: withFallbacks(node.inlineStyle, fallbacks),
    children: node.children.map((child) => withFontFallbacks(child, fallbacks))
  }
}
