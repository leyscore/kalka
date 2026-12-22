import { parse, type CSSStyleDeclarationLike, type CSSStyleRuleLike } from '@acemir/cssom'

import type { DesignDocument, DesignNode, DesignStyleDeclaration } from '../types'
import { parseSelector, SelectorIndex, subjectOf, type Subject } from './selectors'
import { expandShorthands } from './shorthands'

/** What text takes from the element around it. */
const INHERITED = ['color', 'font-family', 'font-size', 'font-weight', 'line-height'] as const

/** `rem` in pixels, with no page to say otherwise. */
const REM = 16

/** The style rules of a sheet in order, those of conditional blocks taken to apply. */
function* styleRules(rules: readonly unknown[]): Generator<CSSStyleRuleLike> {
  for (const rule of rules) {
    if (typeof rule !== 'object' || rule === null) continue
    if ('selectorText' in rule && 'style' in rule && typeof rule.selectorText === 'string')
      yield rule as CSSStyleRuleLike
    else if ('cssRules' in rule && Array.isArray(rule.cssRules)) yield* styleRules(rule.cssRules)
  }
}

const selectorsOf = ({ selectorText }: CSSStyleRuleLike) =>
  selectorText.split(',').map((selector) => selector.trim())

/** Works out `calc(4px * 2)`, the one form Tailwind's spacing scale comes in. */
function multiply(value: string): string {
  const product = /^calc\((?<size>[-\d.]+)(?<unit>rem|px)?\s*\*\s*(?<times>[-\d.]+)\)$/.exec(value)
  if (!product?.groups) return value
  const { size, unit, times } = product.groups
  const pixels = Number.parseFloat(size) * Number.parseFloat(times) * (unit === 'rem' ? REM : 1)
  return Number.isFinite(pixels) ? `${pixels}px` : value
}

/** A rule's declarations with its variables put in; one left with nothing is not declared. */
function readStyle(
  style: CSSStyleDeclarationLike,
  variables: DesignStyleDeclaration
): DesignStyleDeclaration {
  const read: DesignStyleDeclaration = {}
  for (const property of Array.from(style)) {
    const value = style
      .getPropertyValue(property)
      .replaceAll(/var\((--[\w-]+)(?:,[^)]+)?\)/g, (_, name: string) => variables[name] ?? '')
    if (value) read[property] = multiply(value)
  }
  return expandShorthands(read)
}

/** A rule's place in the cascade, and its declarations. */
interface CascadeEntry {
  specificity: number
  order: number
  style: DesignStyleDeclaration
}

/** A stylesheet, indexed so that an element only meets the rules that may concern it. */
class Cascade {
  readonly #rules = new SelectorIndex<CascadeEntry>()

  constructor(cssText: string) {
    const rules = [...styleRules(parse(cssText).cssRules)]
    const variables: DesignStyleDeclaration = {}
    for (const rule of rules)
      if (selectorsOf(rule).includes(':root')) Object.assign(variables, readStyle(rule.style, {}))

    let order = 0
    for (const rule of rules) {
      const selectors = selectorsOf(rule).flatMap((text) => parseSelector(text) ?? [])
      // Most of a generated sheet is for a page's other elements, or for what only a browser has.
      if (selectors.length === 0) continue
      const style = readStyle(rule.style, variables)
      for (const selector of selectors) {
        this.#rules.add(selector, { specificity: selector.specificity, order, style })
        order += 1
      }
    }
  }

  /** The declarations for an element, from the weakest to the strongest. */
  stylesFor(subject: Subject): DesignStyleDeclaration[] {
    return this.#rules
      .find(subject)
      .sort((a, b) => a.specificity - b.specificity || a.order - b.order)
      .map((entry) => entry.style)
  }
}

function withStyle(
  node: DesignNode,
  cascade: Cascade,
  parent: { subject: Subject; style: DesignStyleDeclaration } | null
): DesignNode {
  if (node.type === 'text') return node
  const subject = subjectOf(node, parent?.subject ?? null)
  const style: DesignStyleDeclaration = {}
  for (const property of INHERITED) {
    const value = parent?.style[property]
    if (value) style[property] = value
  }
  Object.assign(style, ...cascade.stylesFor(subject), expandShorthands(node.inlineStyle ?? {}))
  return {
    ...node,
    computedStyle: Object.keys(style).length > 0 ? style : undefined,
    children: node.children.map((child) => withStyle(child, cascade, { subject, style }))
  }
}

/**
 * Gives a document's elements the styles its own sheets and `cssText` set. This is for where there
 * is no browser: it knows tags, ids and classes, variables of `:root`, and inheritance for text,
 * and computes no layout.
 */
export function computeHeadlessStyles(document: DesignDocument, cssText = ''): DesignDocument {
  const sheets = [...(document.stylesheets ?? []).map((sheet) => sheet.cssText), cssText]
  const cascade = new Cascade(sheets.join('\n'))
  return { ...document, children: document.children.map((node) => withStyle(node, cascade, null)) }
}
