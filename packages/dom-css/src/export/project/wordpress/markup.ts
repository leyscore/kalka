import {
  attributeWords,
  escapeAttribute,
  escapeText,
  isFlag,
  isVoidTag
} from '#dom-css/export/markup-text'
import { compact } from 'es-toolkit/array'

import { namingClass } from '../names'
import { everyNode, isBlank, isChosen } from '../nodes'
import type { ProjectElement, ProjectNode } from '../types'
import { usualValue } from '../unify'

/** What an element's attributes are on each page, by attribute. */
export type Look = Record<string, Record<string, string | null>>

/** Marks an element that looks otherwise on some pages, with the number of its look. */
const LOOK = 'data-kalka-look'

/** Tags that are in a line of text, and that the editor keeps as formatting of it. */
const FORMATS = new Set(
  attributeWords(
    'a abbr b cite code data del dfn em i ins kbd mark q s samp small span strong sub sup time u var'
  )
)

/** Tags the editor lets people write in, or put other blocks in, with the rest left as HTML. */
const BOXES = new Set([
  ...FORMATS,
  ...attributeWords(
    'div section article header footer main nav aside figure figcaption blockquote address hgroup ' +
      'h1 h2 h3 h4 h5 h6 p ul ol li dl dt dd form fieldset legend label button'
  )
])

/** Tags that WordPress's own Group can be, as its settings list them. */
const GROUPS = new Set(attributeWords('div header main section article aside footer'))

const HEADING = /^h([1-6])$/

/** Attributes the editor can save again as they were. Anything else has its element stay HTML. */
const SAVED =
  /^(?:class|id|style|href|target|rel|title|role|lang|dir|for|type|name|value|popover|popovertarget|popovertargetaction|hidden|alt|src|width|height|loading|tabindex|datetime|cite|action|method|onclick|aria-[\w-]+|data-[\w-]+)$/

type Attributes = Record<string, string>

/** The JSON of a block, with nothing in it that could end the comment it is in. */
const attributesJSON = (attributes: Record<string, unknown>): string =>
  JSON.stringify(attributes)
    .replaceAll('--', String.raw`\u002d\u002d`)
    .replaceAll('<', String.raw`\u003c`)
    .replaceAll('>', String.raw`\u003e`)
    .replaceAll('&', String.raw`\u0026`)
    .replaceAll(String.raw`\"`, String.raw`\u0022`)

/** A block, or without `html` one that WordPress draws by itself. */
export function block(name: string, attributes: Record<string, unknown>, html?: string): string {
  const json = Object.keys(attributes).length > 0 ? ` ${attributesJSON(attributes)}` : ''
  if (html === undefined) return `<!-- wp:${name}${json} /-->`
  return `<!-- wp:${name}${json} -->${html}<!-- /wp:${name} -->`
}

const RAW = new Set(['script', 'style'])

function tagHTML(tag: string, attributes: Attributes, inner: string): string {
  const written = Object.entries(attributes).map(([name, value]) =>
    value === '' && isFlag(name) ? ` ${name}` : ` ${name}="${escapeAttribute(value)}"`
  )
  const start = `<${tag}${written.join('')}>`
  return isVoidTag(tag) ? start : `${start}${inner}</${tag}>`
}

/** Whether nodes are words, some of them formatted, as people write in one field. */
function isRich(nodes: readonly ProjectNode[]): boolean {
  return nodes.every((node) => {
    if (node.type === 'text') return true
    if (node.type !== 'element') return false
    const names = Object.keys(node.attributes)
    if (!names.every((name) => SAVED.test(name) && name !== 'onclick')) return false
    // The editor drops formatting that is around no words, such as a dot drawn with a span.
    return node.tag === 'br' || (FORMATS.has(node.tag) && isRich(node.children) && hasWords(node))
  })
}

const hasBareWords = (nodes: readonly ProjectNode[]): boolean =>
  nodes.some((node) => node.type === 'text' && !isBlank(node))

/** Tags that hold one text, even when all of it is formatted. */
const TEXTS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li'])

/** Whether an element is one text to write in, rather than a row of links with one each. */
function isText({ tag, children }: ProjectElement): boolean {
  const parts = children.filter((node) => !isBlank(node))
  const isOne = TEXTS.has(tag) || parts.length === 1 || hasBareWords(children)
  return isOne && isRich(children) && hasWords(...children)
}

const hasWords = (...nodes: ProjectNode[]): boolean => {
  for (const node of everyNode(nodes)) if (node.type === 'text' && !isBlank(node)) return true
  return false
}

/** Tags in a line of text, where a space at an end parts it from the words beside it. */
const isInText = (tag: string) => FORMATS.has(tag) || tag === 'label'

/** Nodes without the line breaks that only lay out the code, which the editor would make real. */
const inOneLine = (nodes: readonly ProjectNode[]): ProjectNode[] =>
  nodes.map((node) => {
    if (node.type === 'text') return { ...node, text: node.text.replaceAll(/[ \t\n\f\r]+/g, ' ') }
    if (node.type !== 'element' || node.keepsSpaces) return node
    const children = inOneLine(node.children)
    return { ...node, children: isInText(node.tag) ? children : trimmed(children) }
  })

/** Nodes without the spaces at their ends. */
function trimmed(nodes: readonly ProjectNode[]): ProjectNode[] {
  const start = nodes.findIndex((node) => !isBlank(node))
  const end = nodes.findLastIndex((node) => !isBlank(node))
  return nodes.slice(start, end + 1).map((node, at) => {
    if (node.type !== 'text') return node
    const words = at === 0 ? node.text.replace(/^ /, '') : node.text
    return { ...node, text: at === end - start ? words.replace(/ $/, '') : words }
  })
}

/**
 * Writes markup as blocks that draw it exactly: those of WordPress where they can, those of the
 * theme (`theme/blocks.js`) where an element has more to it than they allow, and HTML for what
 * neither can edit, such as drawings and forms' fields.
 */
export class BlockWriter {
  /** Whether the spaces show of what is being written, for an element around it or all of them. */
  #keepsSpaces: boolean

  constructor(
    /** An attribute's value as the theme has it, with links that lead to its pages. */
    private readonly address: (name: string, value: string) => string,
    /** What stands for a component, or for what a page puts in the layout. */
    private readonly place: (node: ProjectNode) => string,
    /** The looks of elements that follow the page, by the number they are marked with. */
    readonly looks: Look[],
    /** Whether the spaces of all the markup show. */
    keepsSpaces: boolean
  ) {
    this.#keepsSpaces = keepsSpaces
  }

  #attributes(element: ProjectElement): Attributes {
    const attributes: Attributes = {}
    const look: Look = {}
    for (const [name, value] of Object.entries(element.attributes)) {
      if (typeof value === 'string') attributes[name] = this.address(name, value)
      if (!isChosen(value)) continue
      const said = (words: string | null) => (words === null ? null : this.address(name, words))
      look[name] = Object.fromEntries([...value.values].map(([page, own]) => [page, said(own)]))
      const usual = said(usualValue(value.values))
      if (usual !== null) attributes[name] = usual
    }
    if (Object.keys(look).length > 0) {
      attributes[LOOK] = String(this.looks.length)
      this.looks.push(look)
    }
    return attributes
  }

  /** Markup as HTML, with no block in it. */
  html(nodes: readonly ProjectNode[], isRaw = false): string {
    return nodes
      .map((node) => {
        if (node.type === 'text') return isRaw ? node.text : escapeText(node.text)
        if (node.type === 'comment') return `<!--${node.text}-->`
        if (node.type !== 'element') return ''
        const inner = this.html(node.children, RAW.has(node.tag))
        return tagHTML(node.tag, this.#attributes(node), inner)
      })
      .join('')
  }

  /** Blocks one after the other, with the spaces that were between them. */
  blocks(nodes: readonly ProjectNode[]): string {
    const written: string[] = []
    let words: ProjectNode[] = []
    const endWords = () => {
      written.push(this.#line(words))
      words = []
    }
    for (const node of nodes) {
      if (isRich([node])) {
        words.push(node)
        continue
      }
      endWords()
      if (node.type === 'element') written.push(this.#element(node))
      else if (node.type !== 'comment') written.push(this.place(node))
    }
    endWords()
    return written.join('')
  }

  /** Words between other elements: one block when some are in no element, else one for each. */
  #line(nodes: readonly ProjectNode[]): string {
    if (!hasBareWords(nodes))
      return nodes
        .map((node) => (node.type === 'element' ? this.#element(node) : this.html([node])))
        .join('')
    const html = this.html(this.#keepsSpaces ? nodes : inOneLine(nodes))
    const words = html.trim()
    const start = html.indexOf(words)
    const content = block('kalka/words', {}, words)
    return html.slice(0, start) + content + html.slice(start + words.length)
  }

  #element(element: ProjectElement): string {
    const around = this.#keepsSpaces
    this.#keepsSpaces ||= element.keepsSpaces ?? false
    const written = this.#written(element)
    this.#keepsSpaces = around
    return written
  }

  #written(element: ProjectElement): string {
    const { tag } = element
    const names = Object.keys(element.attributes)
    const isSaved = names.every((name) => SAVED.test(name))
    if (tag === 'img' && isSaved) {
      const attributes = this.#attributes(element)
      return block('kalka/image', { attributes }, tagHTML(tag, attributes, ''))
    }
    if (!isSaved || !BOXES.has(tag)) return block('html', {}, this.html([element]))
    if (isText(element)) return this.#words(element)
    if (this.#isList(element)) return this.#list(element)
    return this.#box(element)
  }

  /** Whether one of WordPress's own blocks can have all that the element has. */
  #isPlain({ attributes }: ProjectElement): boolean {
    return Object.entries(attributes).every(
      ([name, value]) => (name === 'class' || name === 'id') && typeof value === 'string'
    )
  }

  /** One of WordPress's own blocks for the element, `own` being the class it always has. */
  #core(
    name: string,
    element: ProjectElement,
    inner: string,
    { own = '', settings = {} }: { own?: string; settings?: Record<string, unknown> } = {}
  ): string {
    const { class: className = '', ...attributes } = this.#attributes(element)
    const classes = attributeWords(className).join(' ')
    const all = compact([own, classes]).join(' ')
    const written = all ? { ...attributes, class: all } : attributes
    const json = classes ? { ...settings, className: classes } : settings
    return block(name, json, tagHTML(element.tag, written, inner))
  }

  #words(element: ProjectElement): string {
    const { tag, children } = element
    const heading = HEADING.exec(tag)
    if ((tag === 'p' || heading) && this.#isPlain(element) && this.#isPlainSpaced(element)) {
      const inner = this.html(children)
      if (!heading) return this.#core('paragraph', element, inner)
      const level = Number(heading[1])
      const settings = level === 2 ? {} : { level }
      return this.#core('heading', element, inner, { own: 'wp-block-heading', settings })
    }
    const attributes = this.#attributes(element)
    const line = this.#keepsSpaces ? children : inOneLine(children)
    const html = tagHTML(
      tag,
      attributes,
      this.html(this.#keepsSpaces || isInText(tag) ? line : trimmed(line))
    )
    return block('kalka/text', { tag, attributes }, html)
  }

  /** Whether every space in some words would be the same once the editor laid them out again. */
  #isPlainSpaced({ keepsSpaces, children }: ProjectElement): boolean {
    if (!this.#keepsSpaces && !keepsSpaces) return true
    return [...everyNode(children)].every(
      (node) => node.type !== 'text' || !/^\s|\s$|\s{2}|[\n\t]/.test(node.text)
    )
  }

  #isList(element: ProjectElement): boolean {
    const { tag, children } = element
    const items = children.filter((node) => node.type === 'element')
    return (
      (tag === 'ul' || tag === 'ol') &&
      this.#isPlain(element) &&
      items.length > 0 &&
      children.every((node) => node.type === 'element' || isBlank(node)) &&
      items.every(
        (item) =>
          item.tag === 'li' && this.#isPlain(item) && this.#isPlainSpaced(item) && isText(item)
      )
    )
  }

  #list(element: ProjectElement): string {
    const items = element.children.map((node) =>
      node.type === 'element'
        ? this.#core('list-item', node, this.html(node.children))
        : this.html([node])
    )
    const settings = element.tag === 'ol' ? { ordered: true } : {}
    return this.#core('list', element, items.join(''), { own: 'wp-block-list', settings })
  }

  #box(element: ProjectElement): string {
    const { tag, children } = element
    const inner = this.blocks(children)
    const called = namingClass(element)
    const metadata = called ? { metadata: { name: called } } : {}
    // An empty Group asks in the editor what to put in it.
    if (GROUPS.has(tag) && this.#isPlain(element) && children.some((node) => !isBlank(node))) {
      const own = tag === 'div' ? {} : { tagName: tag }
      const settings = { ...metadata, ...own, layout: { type: 'default' } }
      return this.#core('group', element, inner, { own: 'wp-block-group', settings })
    }
    const attributes = this.#attributes(element)
    const html = tagHTML(tag, attributes, inner)
    return block('kalka/box', { ...metadata, tag, attributes }, html)
  }
}
