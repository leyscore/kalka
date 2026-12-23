import { twirl } from 'twirlwind'

import type { DesignDocument, DesignElement, DesignNode } from '../types'
import {
  attributeWords,
  escapeAttribute,
  escapeText,
  isFlag,
  isVoidTag,
  joinClasses
} from './markup-text'
import { childIndent, indentsChildren } from './pretty'
import { styleToCSS } from './sharing'

export interface SerializeHTMLOptions {
  /** Where an element's own style goes: its `style` attribute, or utilities in its `class`. */
  style?: 'inline' | 'tailwind'
  /** The theme's tokens, which a utility can use by name instead of through `var()`. */
  themeVariables?: readonly string[]
  /** One element per line, indented by depth, where whitespace leaves the rendering alone. */
  pretty?: boolean
  /** How deep the document's top elements sit when pretty, for a page that wraps them. */
  depth?: number
}

/** The Tailwind utilities that draw an element's own style. */
export function styleUtilities(
  { inlineStyle = {} }: DesignElement,
  themeVariables: readonly string[]
): string {
  const css = styleToCSS(inlineStyle)
  return css && twirl(css, { theme: { variables: themeVariables } })
}

/** Writes nodes into one string, piece by piece, so nesting never copies what is inside again. */
class HTMLWriter {
  /** Every class written so far. */
  readonly classes = new Set<string>()
  readonly #out: string[] = []
  readonly #themeVariables: readonly string[] | null

  constructor({ style, themeVariables = [] }: SerializeHTMLOptions) {
    this.#themeVariables = style === 'tailwind' ? themeVariables : null
  }

  /** An element's attributes with its style in the form this writer gives it. */
  #attributes(element: DesignElement): Record<string, string | undefined> {
    const { attrs } = element
    if (this.#themeVariables) {
      const utilities = styleUtilities(element, this.#themeVariables)
      if (!utilities) return attrs
      return { ...attrs, style: undefined, class: joinClasses(attrs.class, utilities) }
    }
    const css = element.inlineStyle ? styleToCSS(element.inlineStyle) : ''
    return css ? { ...attrs, style: css } : attrs
  }

  #open(element: DesignElement): void {
    // The name keeps its case, which SVG has in `linearGradient` and others.
    this.#out.push('<', element.tagName)
    for (const [name, value] of Object.entries(this.#attributes(element))) {
      if (value && name === 'class')
        for (const word of attributeWords(value)) this.classes.add(word)
      if (value) this.#out.push(' ', name, '="', escapeAttribute(value), '"')
      else if (value === '' && isFlag(name)) this.#out.push(' ', name)
    }
    this.#out.push('>')
  }

  /** CSS goes in a page as it is, where `>` is no reference; it can hold no end tag. */
  #sheet({ children }: DesignElement): void {
    for (const child of children)
      if (child.type === 'text') this.#out.push(child.text.replaceAll(/<\/(?=style)/gi, '<\\/'))
  }

  breakLine(depth: number): void {
    this.#out.push(childIndent(depth))
  }

  /** Writes a node; at a `depth`, its boxes go on lines of their own below it. */
  write(node: DesignNode, depth?: number): void {
    if (node.type === 'text') {
      this.#out.push(escapeText(node.text))
      return
    }
    this.#open(node)
    if (isVoidTag(node.tagName)) return
    const indented = depth !== undefined && indentsChildren(node)
    const inner = indented ? depth + 1 : undefined
    if (node.tagName === 'style') this.#sheet(node)
    else
      for (const child of node.children) {
        if (inner !== undefined) this.breakLine(inner)
        this.write(child, inner)
      }
    if (indented) this.breakLine(depth)
    this.#out.push('</', node.tagName, '>')
  }

  toString(): string {
    return this.#out.join('')
  }
}

export function serializeNode(
  node: DesignNode,
  options: SerializeHTMLOptions = {},
  depth = 0
): string {
  const writer = new HTMLWriter(options)
  writer.write(node, options.pretty ? depth : undefined)
  return writer.toString()
}

/** A document as HTML, and the classes in it, which a stylesheet made for it has to cover. */
export function writeHTML(
  { children, tokens }: DesignDocument,
  options: SerializeHTMLOptions = {}
): { html: string; classes: string[] } {
  const { pretty, depth = 0, themeVariables = tokens?.themeVariables() } = options
  const writer = new HTMLWriter({ ...options, themeVariables })
  for (const [index, node] of children.entries()) {
    if (pretty && index > 0) writer.breakLine(depth)
    writer.write(node, pretty ? depth : undefined)
  }
  return { html: writer.toString(), classes: [...writer.classes] }
}

export function serializeHTML(document: DesignDocument, options?: SerializeHTMLOptions): string {
  return writeHTML(document, options).html
}
