import { escapeAttribute, escapeText, isVoidTag } from '#dom-css/export/markup-text'
import { omit } from 'es-toolkit/object'

import { es, jsx } from '@kalka/emit'

import { attributeOf, everyNode, plainValue } from '../nodes'
import {
  CHILDREN,
  type ProjectElement,
  type ProjectNode,
  type ProjectUse,
  type ProjectValue,
  type SiteProject
} from '../types'
import { chosenValue } from '../values'
import { attributeName, PropRoles, valueFor, type AttributeRole } from './roles'
import { DrawnSpaces } from './spaces'

type SyntaxNode = es.SyntaxNode

/** The helpers in `src/lib` that markup may need, by the name it has for them. */
export const PAGE_SCRIPT = 'PageScript'
export const INLINE_EVENTS = 'inlineEvents'

/** A script the browser runs, rather than data in a script tag. */
const RUNS = /^(?:|module|(?:text|application)\/(?:java|ecma)script)$/i
/** What a button that leads to another page says it does. */
const LEADS = /^location\.href = ("(?:[^"\\]|\\.)*")$/

const wordsIn = (nodes: readonly ProjectNode[]): string =>
  [...everyNode(nodes)].map((node) => (node.type === 'text' ? node.text : '')).join('')

/** Text between tags: as it is where JSX reads it so, with entities where those are usual. */
function lineText(value: string): SyntaxNode {
  if (/[{}\u2028\u2029]/.test(value)) return jsx.text(value)
  const raw = escapeText(value).replaceAll('\u00A0', '&nbsp;')
  return { type: 'JSXText', raw, value: raw }
}

/** Text of which every space and line break shows. */
const keptText = (value: string): SyntaxNode =>
  /[\r\n]/.test(value) ? jsx.template(value) : jsx.text(value)

/** `{__html: …}`: what an element holds, as the browser is to read it. */
const rawHTML = (html: string): SyntaxNode =>
  jsx.attribute(
    'dangerouslySetInnerHTML',
    jsx.container(
      es.object([['__html', es.child(jsx.template(html), 'expression') ?? es.string(html)]])
    )
  )

/** Markup as HTML, or nothing when a prop has a say in it. */
function asHTML(nodes: readonly ProjectNode[]): string | undefined {
  const parts: string[] = []
  for (const node of nodes) {
    if (node.type === 'text') parts.push(escapeText(node.text))
    else if (node.type === 'comment') parts.push(`<!--${node.text}-->`)
    else if (node.type !== 'element') return undefined
    else {
      const attributes = Object.entries(node.attributes).map(([name, value]) =>
        typeof value === 'string' ? ` ${name}="${escapeAttribute(value)}"` : undefined
      )
      const isRaw = node.tag === 'script' || node.tag === 'style'
      const inside = isRaw ? wordsIn(node.children) : asHTML(node.children)
      if (attributes.includes(undefined) || inside === undefined) return undefined
      const end = isVoidTag(node.tag) ? '' : `${inside}</${node.tag}>`
      parts.push(`<${node.tag}${attributes.join('')}>${end}`)
    }
  }
  return parts.join('')
}

/** Has a text field or a list start with what it holds, as React wants to be told. */
function withStart(element: ProjectElement): ProjectElement {
  const { tag, attributes, children } = element
  if (tag === 'textarea') {
    const isPlain = children.every(({ type }) => type === 'text')
    if (!isPlain || children.length === 0) return element
    return { ...element, attributes: { ...attributes, value: wordsIn(children) }, children: [] }
  }
  if (tag !== 'select' || 'multiple' in attributes) return element
  let value: ProjectValue | undefined
  const unselected = (node: ProjectNode): ProjectNode => {
    if (node.type !== 'element') return node
    if ('selected' in node.attributes)
      value = attributeOf(node, 'value') ?? wordsIn(node.children).trim()
    return {
      ...node,
      attributes: omit(node.attributes, ['selected']),
      children: node.children.map(unselected)
    }
  }
  const options = children.map(unselected)
  if (value === undefined) return element
  return { ...element, attributes: { ...attributes, value }, children: options }
}

/** Writes the markup of one site as JSX. */
export class ReactMarkup {
  readonly roles: PropRoles
  readonly #spaces: DrawnSpaces
  readonly #keepsSpaces: boolean

  constructor(site: SiteProject) {
    this.roles = new PropRoles(site.components)
    this.#spaces = new DrawnSpaces(site)
    this.#keepsSpaces = site.keepsSpaces
  }

  /** The nodes as one expression, to return `depth` levels in, `within` being their component. */
  expression(
    nodes: readonly ProjectNode[],
    depth: number,
    { keeps = false, within }: { keeps?: boolean; within?: string } = {}
  ): SyntaxNode {
    this.#spaces.within = within
    return this.#expression(nodes, depth, keeps || this.#keepsSpaces)
  }

  #expression(nodes: readonly ProjectNode[], depth: number, keeps: boolean): SyntaxNode {
    const drawn = keeps ? nodes : this.#spaces.drawn(nodes, null)
    const [only] = drawn
    if (drawn.length === 1 && (only.type === 'element' || only.type === 'use'))
      return this.#node(only, depth, keeps)
    const { children, layout } = this.#children(nodes, null, depth, keeps)
    return {
      ...jsx.fragment([], depth),
      children: layout === 'inline' ? children : lines(children, depth)
    }
  }

  /** The body of every page, with something of the framework's at its end. */
  body(element: ProjectElement, last: SyntaxNode, depth: number): SyntaxNode {
    this.#spaces.within = undefined
    const keeps = this.#keepsSpaces || element.keepsSpaces === true
    const { children, layout } = this.#children(element.children, element, depth, keeps)
    return elementOf('body', this.attributes(element), [...children, last], layout)
  }

  #children(
    nodes: readonly ProjectNode[],
    parent: ProjectElement | null,
    depth: number,
    keeps: boolean
  ): { children: SyntaxNode[]; layout: jsx.ChildLayout } {
    const drawn = keeps
      ? nodes.filter(({ type }) => type !== 'comment')
      : this.#spaces.drawn(nodes, parent)
    const write = (node: ProjectNode) => this.#node(node, depth + 1, keeps)
    const isSpace = (node: ProjectNode) => node.type === 'text' && node.text === ' '
    const inLine = drawn.some((node) =>
      node.type === 'text' ? keeps || !isSpace(node) : node.type === 'words'
    )
    if (inLine) return { children: drawn.map(write), layout: 'inline' }
    // A space goes at the end of the line it comes after, as formatters have it.
    const children: SyntaxNode[] = []
    for (const node of drawn) {
      const written = isSpace(node) ? jsx.text(' ') : write(node)
      const last = children.at(-1)
      if (isSpace(node) && last) children.push(TOUCHING)
      children.push(written)
    }
    return { children, layout: depth }
  }

  #node(node: ProjectNode, depth: number, keeps: boolean): SyntaxNode {
    switch (node.type) {
      case 'text':
        return keeps ? keptText(node.text) : lineText(node.text)
      case 'comment':
        return jsx.fragment([], depth)
      case 'words':
      case 'content':
        return jsx.container(es.identifier(node.prop))
      case 'use':
        return this.#use(node, depth, keeps)
      default:
        return this.#element(withStart(node), depth, keeps || node.keepsSpaces === true)
    }
  }

  /** `name="value"`, `name={value}` or the name alone. */
  #attribute(name: string, value: ProjectValue, role?: AttributeRole): SyntaxNode {
    if (typeof value !== 'string') {
      const expression =
        'prop' in value
          ? es.identifier(value.prop)
          : chosenValue(value, (chosen) => valueFor(role, chosen))
      return jsx.attribute(name, jsx.container(expression))
    }
    const written = valueFor(role, value)
    if (written.value === true) return jsx.attribute(name, null)
    const isWords = typeof written.value === 'string'
    return jsx.attribute(name, isWords ? jsx.stringValue(value) : jsx.container(written))
  }

  attributes({ tag, attributes }: Pick<ProjectElement, 'tag' | 'attributes'>): SyntaxNode[] {
    const events: [string, SyntaxNode][] = []
    const written: SyntaxNode[] = []
    for (const [name, value] of Object.entries(attributes)) {
      const role = { tag, name }
      if (!/^on[a-z]/.test(name)) {
        written.push(this.#attribute(attributeName(role), value, role))
        continue
      }
      const address = name === 'onclick' && LEADS.exec(plainValue(value) ?? '')?.[1]
      if (address)
        written.push(
          jsx.attribute(
            'onClick',
            jsx.container(es.parseExpression(`() => window.location.assign(${address})`))
          )
        )
      else events.push([name, this.#eventCode(value)])
    }
    if (events.length > 0)
      written.push(jsx.attribute('ref', jsx.container(es.call(INLINE_EVENTS, [es.object(events)]))))
    return written
  }

  #eventCode(value: ProjectValue): SyntaxNode {
    if (typeof value === 'string') return es.string(value)
    return 'prop' in value ? es.identifier(value.prop) : chosenValue(value, es.string)
  }

  #element(element: ProjectElement, depth: number, keeps: boolean): SyntaxNode {
    const { tag, children } = element
    const attributes = this.attributes(element)
    const holding = (html: string) => jsx.element(tag, [...attributes, rawHTML(html)], [], depth)
    if (tag === 'script' && RUNS.test(plainValue(attributeOf(element, 'type') ?? '') ?? 'data')) {
      const code = wordsIn(children)
      const own = code.trim() ? [jsx.attribute('code', jsx.template(code))] : []
      return jsx.element(PAGE_SCRIPT, [...attributes, ...own], [], depth)
    }
    if (tag === 'script' || tag === 'style') return holding(wordsIn(children))
    // A browser takes a template out of the page it reads, where React would look for it.
    if (children.some((node) => node.type === 'element' && node.tag === 'template')) {
      const html = asHTML(children)
      if (html !== undefined) return holding(html)
    }
    const inside = this.#children(children, element, depth, keeps)
    return elementOf(tag, attributes, inside.children, inside.layout)
  }

  #use({ component, props, content }: ProjectUse, depth: number, keeps: boolean): SyntaxNode {
    const { [CHILDREN]: children = [], ...named } = content
    const attributes = [
      ...Object.entries(props).map(([name, value]) =>
        this.#attribute(name, value, this.roles.of(component, name))
      ),
      ...Object.entries(named)
        .filter(([, nodes]) => nodes.length > 0)
        .map(([name, nodes]) =>
          jsx.attribute(name, jsx.container(this.#expression(nodes, depth + 1, keeps)))
        )
    ]
    const inside = this.#children(children, null, depth, keeps)
    return elementOf(component, attributes, inside.children, inside.layout)
  }
}

/** Stands between two children that are written without a line break between them. */
const TOUCHING = jsx.whitespace('')

function lines(children: readonly SyntaxNode[], depth: number): SyntaxNode[] {
  if (children.length === 0) return []
  const line = (level: number) => jsx.whitespace(`\n${'  '.repeat(level)}`)
  const written = children.flatMap((child, at) => {
    if (child === TOUCHING) return []
    return children[at - 1] === TOUCHING ? [child] : [line(depth + 1), child]
  })
  return [...written, line(depth)]
}

function elementOf(
  tag: string,
  attributes: SyntaxNode[],
  children: SyntaxNode[],
  layout: jsx.ChildLayout
): SyntaxNode {
  const laidOut = layout === 'inline' ? children : lines(children, layout)
  return jsx.element(tag, attributes, laidOut, 'inline')
}
