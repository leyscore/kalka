import { parse } from '@acemir/cssom'

import type { DesignDocument, DesignNode, DesignStyleDeclaration } from '../types'
import { mediaApplies } from './media-query'
import { parseSelector, SelectorIndex, subjectOf, type Subject } from './selectors'
import { expandShorthands } from './shorthands'
import { resolveVariables } from './variables'

/** What text takes from the element around it. */
const INHERITED = [
  'color',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'line-height'
] as const

/** `rem` in pixels, with no page to say otherwise. */
const REM = 16

/** How wide a fragment's window is when nothing says, as in a browser. */
const WINDOW_WIDTH = 1000

/**
 * The style rules of a sheet in order, for a window this wide. Those of conditional blocks other
 * than `@media` are taken to apply.
 */
function* styleRules(rules: readonly CSSRule[], width: number): Generator<CSSStyleRule> {
  const setsStyle = (rule: CSSRule): rule is CSSStyleRule =>
    'selectorText' in rule && 'style' in rule
  for (const rule of rules) {
    if (setsStyle(rule)) yield rule
    else if ('media' in rule && !mediaApplies((rule as CSSMediaRule).media.mediaText, width))
      continue
    else if ('cssRules' in rule && Array.isArray(rule.cssRules))
      yield* styleRules(rule.cssRules, width)
  }
}

const selectorsOf = ({ selectorText }: CSSStyleRule) =>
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
  style: DesignStyleDeclaration,
  variables: DesignStyleDeclaration
): DesignStyleDeclaration {
  const read: DesignStyleDeclaration = {}
  for (const [property, written] of Object.entries(style)) {
    const value = resolveVariables(written, variables)
    if (value) read[property] = multiply(value)
  }
  return expandShorthands(read)
}

const declarationsOf = ({ style }: CSSStyleRule): DesignStyleDeclaration =>
  Object.fromEntries(Array.from(style, (property) => [property, style.getPropertyValue(property)]))

/** The variables among declarations, as written: one may stand for another set later. */
const variablesIn = (style: DesignStyleDeclaration): DesignStyleDeclaration =>
  Object.fromEntries(Object.entries(style).filter(([property]) => property.startsWith('--')))

/** A rule's place in the cascade, and its declarations. */
interface CascadeEntry {
  specificity: number
  order: number
  style: DesignStyleDeclaration
}

/** A stylesheet, indexed so that an element only meets the rules that may concern it. */
class Cascade {
  readonly #rules = new SelectorIndex<CascadeEntry>()
  /** Those of `:root`, which every element has. */
  readonly variables: DesignStyleDeclaration = {}

  constructor(cssText: string, width: number) {
    const rules = [...styleRules(parse(cssText).cssRules, width)]
    for (const rule of rules)
      if (selectorsOf(rule).includes(':root'))
        Object.assign(this.variables, variablesIn(declarationsOf(rule)))

    let order = 0
    for (const rule of rules) {
      const selectors = selectorsOf(rule).flatMap((text) => parseSelector(text) ?? [])
      // Most of a generated sheet is for a page's other elements, or for what only a browser has.
      if (selectors.length === 0) continue
      const style = readStyle(declarationsOf(rule), this.variables)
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

/** What an element's children take from it. */
interface Around {
  subject: Subject
  style: DesignStyleDeclaration
  /** Those of `:root`, and those set in `style` attributes on the way. */
  variables: DesignStyleDeclaration
}

function withStyle(node: DesignNode, cascade: Cascade, parent: Around | null): DesignNode {
  if (node.type === 'text') return node
  const subject = subjectOf(node, parent?.subject ?? null)
  const style: DesignStyleDeclaration = {}
  for (const property of INHERITED) {
    const value = parent?.style[property]
    if (value) style[property] = value
  }
  const inline = node.inlineStyle ?? {}
  const own = variablesIn(inline)
  const around = parent?.variables ?? cascade.variables
  const variables = Object.keys(own).length > 0 ? { ...around, ...own } : around
  Object.assign(style, ...cascade.stylesFor(subject), readStyle(inline, variables))
  return {
    ...node,
    computedStyle: Object.keys(style).length > 0 ? style : undefined,
    children: node.children.map((child) => withStyle(child, cascade, { subject, style, variables }))
  }
}

/**
 * Gives a document's elements the styles that `cssText` sets. This is for where there
 * is no browser: it knows tags, ids and classes, variables of `:root`, and inheritance for text,
 * and computes no layout.
 */
export function computeHeadlessStyles(
  document: DesignDocument,
  cssText = '',
  width = WINDOW_WIDTH
): DesignDocument {
  const cascade = new Cascade(cssText, width)
  return { ...document, children: document.children.map((node) => withStyle(node, cascade, null)) }
}
