import { attributeWords } from '#dom-css/export/markup-text'
// eslint-disable-next-line kalka/no-mixed-case-acronym-identifiers -- Upstream export spelling.
import { parse, walk, type CssNode as CSSNode, type Selector } from 'css-tree'

import type { ProjectElement, ProjectNode } from '../types'

/** The element that Shopify puts around a section. */
export interface SectionBox {
  tag: string
  class?: string
}

const BOX_TAGS = new Set(['article', 'aside', 'div', 'footer', 'header', 'section'])

/** The class of a box that is there for Shopify only, and lays nothing out. */
export const UNBOXED = 'kalka-unboxed'
export const UNBOXED_CSS = `.${UNBOXED} {\n  display: contents;\n}`

/** An element as the box of a section, when Shopify can draw that box just as it is. */
export function boxOf({ tag, attributes, keepsSpaces }: ProjectElement): SectionBox | null {
  const { class: classes = '', ...others } = attributes
  if (keepsSpaces || !BOX_TAGS.has(tag) || Object.keys(others).length > 0) return null
  if (typeof classes !== 'string' || /["'<>&]/.test(classes)) return null
  return classes ? { tag, class: classes } : { tag }
}

const WRAPPER_TAGS = new Set(['div', 'main', 'section'])

/** An element around all sections of a page, as a JSON template says it: `main#top.home`. */
export function wrapperOf({ tag, attributes, keepsSpaces }: ProjectElement): string | null {
  const { class: classes = '', id = '', ...others } = attributes
  if (keepsSpaces || !WRAPPER_TAGS.has(tag) || Object.keys(others).length > 0) return null
  if (typeof classes !== 'string' || typeof id !== 'string') return null
  const names = attributeWords(classes)
  if (![...names, id || 'none'].every((name) => /^[a-z_][\w-]*$/i.test(name))) return null
  return [tag, id && `#${id}`, ...names.map((name) => `.${name}`)].join('')
}

const ORDER = /^(?:first|last|only|nth|nth-last)-(?:child|of-type)$/

/** Part of a selector that is for one element, and depends on what is around it. */
interface PlacedPart {
  tag?: string
  id?: string
  classes: string[]
  /** Whether it asks what is beside the element, and not only what holds it. */
  isOrder: boolean
}

/** The parts of a selector between its combinators, each with those. */
function partsOf(selector: Selector): { nodes: CSSNode[]; before?: string; after?: string }[] {
  const parts: { nodes: CSSNode[]; before?: string; after?: string }[] = [{ nodes: [] }]
  for (const node of selector.children) {
    const part = parts[parts.length - 1]
    if (node.type !== 'Combinator') {
      part.nodes.push(node)
      continue
    }
    part.after = node.name
    parts.push({ nodes: [], before: node.name })
  }
  return parts.filter(({ nodes }) => nodes.length > 0)
}

function asksOrder(node: CSSNode): boolean {
  let found = false
  walk(node, (inner) => {
    if (inner.type === 'PseudoClassSelector' && ORDER.test(inner.name.toLowerCase())) found = true
  })
  return found
}

/**
 * What the rules of a site say of elements by their place. A box that Shopify adds around some of
 * a page changes the place of those, and so may take such rules away from them.
 */
export class PlacedRules {
  readonly #parts: PlacedPart[] = []

  constructor(css: string) {
    walk(parse(css, { positions: false }), {
      visit: 'Rule',
      enter: (rule) => {
        // What cannot be read could be about anything.
        if (rule.prelude.type === 'Raw') this.#parts.push({ classes: [], isOrder: true })
        else walk(rule.prelude, { visit: 'Selector', enter: (selector) => this.#read(selector) })
      }
    })
  }

  #read(selector: Selector): void {
    for (const { nodes, before = ' ', after = ' ' } of partsOf(selector)) {
      const isOrder = /[+~]/.test(before + after) || nodes.some(asksOrder)
      if (!isOrder && before !== '>') continue
      const part: PlacedPart = { classes: [], isOrder }
      for (const node of nodes) {
        if (node.type === 'TypeSelector' && node.name !== '*') part.tag = node.name.toLowerCase()
        if (node.type === 'IdSelector') part.id = node.name
        if (node.type === 'ClassSelector') part.classes.push(node.name)
      }
      this.#parts.push(part)
    }
  }

  /** Whether some rule could be for the element because of where it is, or of what is beside it. */
  isFor(node: ProjectNode, only?: 'order'): boolean {
    if (node.type !== 'element') return node.type !== 'text' && node.type !== 'comment'
    const { class: classes, id } = node.attributes
    const own = typeof classes === 'object' ? null : new Set(attributeWords(classes))
    return this.#parts.some(
      (part) =>
        (part.isOrder || !only) &&
        (part.tag === undefined || part.tag === node.tag) &&
        (part.id === undefined || typeof id === 'object' || part.id === id) &&
        (own === null || part.classes.every((name) => own.has(name.replaceAll('\\', ''))))
    )
  }
}
