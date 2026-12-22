import {
  createDefaultNode,
  cssClassStyle,
  SceneGraph,
  type CSSClass,
  type CSSClassKind
} from '@kalka/scene-graph'

import type { DesignStyleDeclaration } from '../types'
import { parseStyleDeclarations } from './declarations'
import { cssToNodeChanges } from './scene-graph'

export interface ClassRule {
  name: string
  declarations: DesignStyleDeclaration
}

/** A selector that names one class and nothing else, such as `.btn` or `.md\:px-4`. */
const CLASS_SELECTOR = /^\.((?:\\[0-9a-fA-F]{1,6} ?|\\.|[^\s.#:[\]>+~,{}()\\])+)$/

function unescapeIdentifier(text: string): string {
  return text.replaceAll(
    /\\([0-9a-fA-F]{1,6}) ?|\\(.)/g,
    (_, hex: string | undefined, char: string) =>
      hex ? String.fromCodePoint(Number.parseInt(hex, 16)) : char
  )
}

/** The class a selector names when it names nothing else. */
function classNamed(selector: string): string | null {
  const match = CLASS_SELECTOR.exec(selector)
  return match ? unescapeIdentifier(match[1]) : null
}

/** The end of the block opened at `start`, past nested blocks and strings. */
function blockEnd(css: string, start: number): number {
  let depth = 0
  let quote: string | null = null
  for (let index = start; index < css.length; index++) {
    const char = css[index]
    if (quote) {
      if (char === '\\') index++
      else if (char === quote) quote = null
    } else if (char === '"' || char === "'") quote = char
    else if (char === '{') depth++
    else if (char === '}' && --depth === 0) return index
  }
  return css.length
}

interface TopLevelRule {
  selector: string
  declarations: DesignStyleDeclaration
}

/** The rules at the top level of a stylesheet, in order; an `@media` block comes as one. */
function topLevelRules(css: string): TopLevelRule[] {
  const text = css.replaceAll(/\/\*[\s\S]*?\*\//g, '')
  const rules: TopLevelRule[] = []
  let cursor = 0
  while (cursor < text.length) {
    const open = text.indexOf('{', cursor)
    if (open === -1) break
    const end = blockEnd(text, open)
    rules.push({
      // A statement before the rule, such as `@import`, is not part of its selector.
      selector: text.slice(cursor, open).split(';').at(-1)?.trim() ?? '',
      declarations: parseStyleDeclarations(text.slice(open + 1, end))
    })
    cursor = end + 1
  }
  return rules
}

/**
 * The rules of a stylesheet that style one class, in order: the classes a Kalka folder keeps in
 * its `styles.css`. Other rules, such as the tag reset or `@media` blocks, are skipped.
 */
export function parseClassRules(css: string): ClassRule[] {
  return topLevelRules(css).flatMap(({ selector, declarations }) => {
    const name = classNamed(selector)
    return name === null ? [] : [{ name, declarations }]
  })
}

/** The classes a stylesheet has a rule for, alone or in a list such as `.card, .panel`. */
export function classesStyledBy(css: string): Set<string> {
  const selectors = topLevelRules(css).flatMap(({ selector }) => selector.split(','))
  return new Set(selectors.flatMap((selector) => classNamed(selector.trim()) ?? []))
}

/** What a stylesheet says of the page itself, which no element of its body holds. */
export interface PageRules {
  /** The custom properties its `:root`, `html` and `body` rules define. */
  variables: DesignStyleDeclaration
  /** The other declarations of its `body` rules, and of `html` ones they leave out. */
  body: DesignStyleDeclaration
}

export function parsePageRules(css: string): PageRules {
  const variables: DesignStyleDeclaration = {}
  const html: DesignStyleDeclaration = {}
  const body: DesignStyleDeclaration = {}
  for (const { selector, declarations } of topLevelRules(css)) {
    const names = new Set(selector.split(',').map((name) => name.trim().toLowerCase()))
    const forBody = names.has('body')
    if (!forBody && !names.has('html') && !names.has(':root')) continue
    for (const [property, value] of Object.entries(declarations)) {
      if (property.startsWith('--')) variables[property] = value
      else if (forBody) body[property] = value
      // The root's font size is the page's rem, not its text's size.
      else if (property !== 'font-size') html[property] = value
    }
  }
  return { variables, body: { ...html, ...body } }
}

/** A class rule as a class of `kind`: the layer fields its declarations set. */
export function cssClassFromRule(rule: ClassRule, kind: CSSClassKind): CSSClass {
  const template = createDefaultNode(() => '', kind === 'text' ? 'TEXT' : 'FRAME')
  const changes = cssToNodeChanges(new SceneGraph(), template, rule.declarations)
  return { name: rule.name, kind, style: cssClassStyle(kind, changes) }
}
