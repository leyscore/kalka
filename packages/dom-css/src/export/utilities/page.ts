import { splitTopLevel, stripComments } from '#dom-css/import/declarations'
import { isSafeAttribute } from '#dom-css/runtime/sanitize'
import type { DesignDocument, DesignElement, DesignNode } from '#dom-css/types'
import { sortBy } from 'es-toolkit'

import type { HTMLElementNode, HTMLRule, HTMLSource, HTMLState } from '@kalka/scene-graph'
import { DEFAULT_FONT_FAMILY } from '@kalka/scene-graph'

import { attributeWords } from '../markup-text'
import { baseStyles, browserStyles } from './browser'
import { utilitiesOf, type StyleRule } from './cascade'
import { leftoverCSS, staysCSS, usesClass } from './leftovers'
import { longhands } from './longhands'
import type { Marked, StateOf } from './variants'
import { withDrawnSpaces } from './whitespace'

/**
 * A page written as HTML and CSS, with Tailwind utilities on its elements in place of its rules:
 * their hovers, their changes by the width of the window and what is drawn beside their content
 * as variants, and the rules no utility says in a `<style>` before them.
 */

/** What a page has that a component in a project does not. */
const LEFT_OUT = new Set(
  'base embed head link meta noscript object script style template title'.split(' ')
)

/** The properties an element takes from the one it is in. */
const INHERITED =
  /^(?:--.*|color|cursor|direction|font(?:-.*)?|letter-spacing|line-height|list-style(?:-.*)?|text-(?:align|indent|transform|shadow|wrap)|visibility|white-space|word-spacing|word-break|overflow-wrap|-webkit-font-smoothing)$/

/** What a page is drawn with before its own styles, in a project whose own are Tailwind's. */
const PAGE: ReadonlyMap<string, string> = new Map([
  ['font-family', `${DEFAULT_FONT_FAMILY}, system-ui, sans-serif`],
  ['line-height', 'normal'],
  ['display', 'flow-root']
])

export interface UtilityPageOptions {
  /** The element to write alone, with what it takes from those around it; the page by default. */
  element?: number | null
  /** The layer of an element of the page. */
  layerOf?: (element: number) => string | undefined
}

/** The tags whose `width` and `height` attributes are those of their content. */
const SIZED_TAGS = new Set('canvas embed iframe img object svg video'.split(' '))

type Declaration = StyleRule['declarations'][number]

/** The declarations of a `style` attribute, as those of a rule are told. */
function inlineDeclarations(style: string | undefined): Declaration[] {
  if (!style) return []
  return splitTopLevel(stripComments(style), ';').flatMap((said) => {
    const parts = splitTopLevel(said, ':', 2)
    const [name, written] = parts
    if (parts.length < 2 || name.trim() === '') return []
    const value = written.replace(/!\s*important\s*$/i, '')
    return [{ name: name.trim(), value: value.trim(), important: value !== written }]
  })
}

/** The name of a group, from the class or the tag of the element it is. */
const groupName = ({ name = 'group', attributes = {} }: HTMLElementNode): string =>
  attributeWords(attributes.class).find((word) => /^[a-z][\w-]*$/i.test(word)) ?? name

/** What a browser gives a tag, over what it takes from around it. */
function startingFrom(
  taken: ReadonlyMap<string, string>,
  browser: ReadonlyMap<string, string>
): Map<string, string> {
  return new Map([...taken, ...[...browser].filter(([, value]) => value !== 'inherit')])
}

/** Where the `@layer` a rule is in comes among the layers of a page; the last for one in none. */
function layerPlace({ around }: HTMLRule, html: string): number {
  const layer = around.find((head) => /^@layer\b/i.test(head))
  if (layer === undefined) return Infinity
  const names = (html.match(/@layer\s+[^{;]*/gi) ?? []).flatMap((head) =>
    head.replace(/^@layer/i, '').split(',')
  )
  const name = layer.replace(/^@layer/i, '').trim()
  return names.findIndex((it) => it.trim() === name)
}

/** Rules in the order they win, those of a later layer over any of an earlier one. */
const inLayers = (styles: readonly HTMLState[], layers: readonly number[]): HTMLState[] =>
  sortBy(styles, [({ rule }) => layers[rule]])

class PageReader {
  /** The rules that stay CSS, by their place. */
  readonly #kept: ReadonlySet<number>
  readonly #nodes: ReadonlyMap<number, HTMLElementNode>
  readonly #inside = new Map<number | null, HTMLElementNode[]>()
  readonly #styles = new Map<number, HTMLState[]>()
  /** The names of the elements whose state another looks at. */
  readonly #groups = new Map<number, Marked>()
  readonly #text: string
  /** The variables that are not a color, wherever the page sets them. */
  readonly #pictures: ReadonlySet<string>
  /** Whether text runs another way somewhere in the page. */
  readonly #isTurned: boolean
  readonly css: string

  constructor(
    readonly source: HTMLSource,
    readonly layerOf: (element: number) => string | undefined
  ) {
    const nodes = source.elements(source.outline()[0].id)
    this.#nodes = new Map(nodes.map((node) => [node.id, node]))
    for (const node of nodes) {
      const siblings = this.#inside.get(node.parent)
      if (siblings) siblings.push(node)
      else this.#inside.set(node.parent, [node])
    }
    const kept = new Set<number>()
    const rules = source.rules()
    const layers = rules.map((rule) => layerPlace(rule, source.text))
    for (const [place, rule] of rules.entries()) if (staysCSS(rule)) kept.add(place)
    for (const node of nodes) {
      if (node.name === undefined) continue
      const styles = inLayers(source.styles(node.id), layers)
      this.#styles.set(node.id, styles)
      for (const { rule, states } of styles)
        for (const state of states) if (!this.#mark(node, state)) kept.add(rule)
    }
    this.#kept = kept
    this.css = leftoverCSS(source, kept)
    this.#text = source.text
    this.#pictures = new Set(
      [...source.text.matchAll(/(--[\w-]+)\s*:([^;}"]*)/g)]
        .filter(([, , value]) => /url\(|gradient\(|var\(/.test(value))
        .map(([, name]) => name)
    )
    this.#isTurned = /\brtl\b|writing-mode/i.test(source.text)
  }

  #around(node: HTMLElementNode): HTMLElementNode[] {
    const around: HTMLElementNode[] = []
    let id = node.parent
    while (id !== null) {
      const parent = this.#nodes.get(id)
      if (!parent) break
      if (parent.name !== undefined) around.push(parent)
      id = parent.parent
    }
    return around
  }

  /** Names the element of a state for another to look at; false when it cannot from there. */
  #mark(node: HTMLElementNode, state: StateOf): boolean {
    if (state.element === node.id) return true
    const other = this.#nodes.get(state.element)
    if (!other) return false
    const isAround = this.#around(node).includes(other)
    if (!isAround && other.parent !== node.parent) return false
    const kind = isAround ? 'group' : 'peer'
    const known = this.#groups.get(other.id)
    if (known) return known.kind === kind
    const taken = new Set(this.#near(other).map(({ name }) => name))
    const base = groupName(other)
    let name = base
    for (let at = 2; taken.has(name); at++) name = `${base}-${at}`
    this.#groups.set(other.id, { kind, name })
    return true
  }

  /** The names an element cannot have too: those of groups around it, in it or beside it. */
  #near(node: HTMLElementNode): Marked[] {
    const around = this.#around(node)
    return [...this.#groups].flatMap(([id, mark]) => {
      const other = this.#nodes.get(id)
      if (!other) return []
      const isBeside = mark.kind === 'peer' && other.parent === node.parent
      return isBeside || around.includes(other) || this.#around(other).includes(node) ? [mark] : []
    })
  }

  /** The rules of an element that become utilities, its own `style` last. */
  rulesOf(node: HTMLElementNode, within: ReadonlySet<number>): StyleRule[] {
    const said = (this.#styles.get(node.id) ?? []).filter(
      ({ rule, states }) =>
        !this.#kept.has(rule) && states.every(({ element }) => within.has(element))
    )
    const own = inlineDeclarations(node.attributes?.style)
    const rules: StyleRule[] = [...said, { media: [], states: [], pseudo: null, declarations: own }]
    return rules.map((rule) => ({
      ...rule,
      declarations: rule.declarations
        .filter(({ name }) => !name.startsWith('--') || this.#text.includes(`var(${name}`))
        .flatMap((said) => this.#asColor(said))
    }))
  }

  /** A background that is a variable as the color it is, when the page only gives it colors. */
  #asColor(said: Declaration): Declaration[] {
    const variable = /^var\((--[\w-]+)\)$/.exec(said.value)?.[1]
    if (said.name !== 'background' || !variable || this.#pictures.has(variable)) return [said]
    return [
      { ...said, name: 'background-image', value: 'none' },
      { ...said, name: 'background-color' }
    ]
  }

  /** What an element taken out of its page still takes from those around it. */
  inherited(node: HTMLElementNode): Map<string, string> {
    const taken = new Map(PAGE)
    taken.delete('display')
    const said = this.#around(node)
      .toReversed()
      .flatMap((around) => this.rulesOf(around, new Set()))
      .filter(({ media, states, pseudo }) => !media.length && !states.length && pseudo === null)
      .flatMap(({ declarations }) => declarations)
    for (const { name, value } of said)
      for (const [part, own] of longhands(name, value))
        if (INHERITED.test(part)) taken.set(part, own)
    return taken
  }

  utilities(
    node: HTMLElementNode,
    rules: readonly StyleRule[],
    /** What it starts from when that is more than what the browser gives its tag. */
    from?: ReadonlyMap<string, string>
  ): string[] {
    const { name: tag = 'div', attributes = {} } = node
    const styled = new Set(
      rules.flatMap(({ declarations }) => declarations.map(({ name }) => name.toLowerCase()))
    )
    const around = this.#around(node).map(({ name = '' }) => name)
    const browser = browserStyles({
      tag,
      attributes,
      around,
      styled,
      isTurned: this.#isTurned
    })
    // What a control is reset to says nothing in a page that never sets it.
    if (!this.#text.includes('letter-spacing')) browser.delete('letter-spacing')
    const mark = this.#groups.get(node.id)
    const classes = attributeWords(attributes.class).filter((name) => usesClass(this.css, name))
    return [
      ...classes,
      ...(mark ? [`${mark.kind}/${mark.name}`] : []),
      ...utilitiesOf({
        rules,
        browser: from ? startingFrom(from, browser) : browser,
        base: baseStyles(tag),
        isTurned: this.#isTurned,
        isSized: SIZED_TAGS.has(tag) && ('width' in attributes || 'height' in attributes),
        markOf: ({ element }) => (element === node.id ? null : (this.#groups.get(element) ?? null))
      })
    ]
  }

  inside(id: number | null): readonly HTMLElementNode[] {
    return this.#inside.get(id) ?? []
  }

  node(id: number): HTMLElementNode | undefined {
    return this.#nodes.get(id)
  }

  find(tag: string): HTMLElementNode | undefined {
    return [...this.#nodes.values()].find(({ name }) => name === tag)
  }
}

const DISPLAY = /^(?:\w+-)*(?:flex|grid)$|^(?:block|flow-root|table)$/

/** What the utilities of an element say of how its content is laid out. */
function flowOf(tag: string, utilities: readonly string[], isKept: boolean) {
  const display = utilities.find((it) => DISPLAY.test(it))
  const white = utilities.find((it) => it.startsWith('whitespace-'))
  return {
    isKept: white ? /pre|break-spaces/.test(white) : isKept || tag === 'pre' || tag === 'textarea',
    isBoxes: display !== undefined && /flex|grid/.test(display),
    isBlock:
      display !== undefined ||
      !/^(?:a|abbr|b|code|em|i|kbd|label|mark|q|s|small|span|strong|sub|sup|time|u)$/.test(tag)
  }
}

class PageWriter {
  readonly #reader: PageReader
  /** The elements written so far, whose states others can look at. */
  readonly #within = new Set<number>()
  readonly #blocks = new Set<DesignNode>()

  constructor(reader: PageReader) {
    this.#reader = reader
  }

  #attributes(node: HTMLElementNode, utilities: readonly string[]): Record<string, string> {
    const attrs: Record<string, string> = {}
    for (const [name, value] of Object.entries(node.attributes ?? {})) {
      if (name === 'class' || name === 'style' || !isSafeAttribute(name, value)) continue
      attrs[name] = value
    }
    if (utilities.length > 0) attrs.class = utilities.join(' ')
    return attrs
  }

  element(
    node: HTMLElementNode,
    isKept: boolean,
    from?: ReadonlyMap<string, string>
  ): DesignElement {
    this.#within.add(node.id)
    const rules = this.#reader.rulesOf(node, this.#within)
    const utilities = this.#reader.utilities(node, rules, from)
    return this.#written(node, node.name ?? 'div', utilities, isKept)
  }

  /** A shadow tree, which the utilities of the page do not reach: it keeps its own styles. */
  #asWritten(node: HTMLElementNode): DesignElement {
    const inside = this.#reader.inside(node.id)
    return {
      type: 'element',
      tagName: node.name ?? 'div',
      attrs: Object.fromEntries(
        Object.entries(node.attributes ?? {}).filter((said) => isSafeAttribute(...said))
      ),
      children: inside.flatMap((child): DesignNode[] => {
        if (child.text !== undefined) return [{ type: 'text', text: child.text }]
        return child.name === undefined || child.name === 'script' ? [] : [this.#asWritten(child)]
      })
    }
  }

  /** The whole page as one box, which has what its `html` and its `body` do. */
  page(body: HTMLElementNode): DesignElement {
    const html = this.#reader.find('html')
    for (const node of [html, body]) if (node) this.#within.add(node.id)
    const rules = [html, body].flatMap((node) =>
      node ? this.#reader.rulesOf(node, this.#within) : []
    )
    return this.#written(body, 'div', this.#reader.utilities(body, rules, PAGE), false)
  }

  #written(
    node: HTMLElementNode,
    tagName: string,
    utilities: readonly string[],
    isKept: boolean
  ): DesignElement {
    const flow = flowOf(tagName, utilities, isKept)
    const children = this.#reader.inside(node.id).flatMap((child): DesignNode[] => {
      if (child.text !== undefined) return [{ type: 'text', text: child.text }]
      if (child.name === undefined) return []
      if ('shadowrootmode' in (child.attributes ?? {})) return [this.#asWritten(child)]
      if (LEFT_OUT.has(child.name)) return []
      return [this.element(child, flow.isKept)]
    })
    const element: DesignElement = {
      type: 'element',
      tagName,
      attrs: this.#attributes(node, utilities),
      children: withDrawnSpaces(children, flow, this.#blocks)
    }
    const layer = this.#reader.layerOf(node.id)
    if (layer !== undefined) element.sourceSceneNodeId = layer
    if (utilities.some((it) => DISPLAY.test(it) && !it.startsWith('inline')))
      this.#blocks.add(element)
    return element
  }
}

const styleElement = (css: string): DesignElement => ({
  type: 'element',
  tagName: 'style',
  attrs: {},
  children: [{ type: 'text', text: css }]
})

/** A page, or one element of it, as a document whose elements have their utilities as classes. */
export function utilityPageDocument(
  source: HTMLSource,
  { element = null, layerOf = () => undefined }: UtilityPageOptions = {}
): DesignDocument {
  const reader = new PageReader(source, layerOf)
  const writer = new PageWriter(reader)
  const alone = element === null ? undefined : reader.node(element)
  const body = reader.find('body')
  const children: DesignNode[] = reader.css ? [styleElement(reader.css)] : []
  if (alone && alone.name !== 'body')
    children.push(writer.element(alone, false, reader.inherited(alone)))
  else if (body) children.push(writer.page(body))
  return { type: 'document', children }
}
