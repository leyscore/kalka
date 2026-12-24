import { html as parse5HTML, parse, serializeOuter, type DefaultTreeAdapterTypes } from 'parse5'
import * as v from 'valibot'

import { parseStyleDeclarations, type DesignElement, type DesignNode } from '@kalka/dom-css/import'
import { parseKalkaPage } from '@kalka/engine'

import { ATTR, LAYER_TYPES, type LayerType } from './constants'

/**
 * Children in order, elements and text, with the comments among them apart: each at the index
 * of the child it comes before, so the children are what dom-css reads.
 */
export interface PageFragment {
  children: PageNode[]
  comments?: Array<[number, string]>
}

/**
 * An element of a page as dom-css reads it. Its `style` attribute is read into `inlineStyle` and
 * left out of `attrs`, and so is the props attribute when it holds valid JSON: `props` is that
 * JSON, parsed.
 */
export interface PageElement extends DesignElement {
  children: PageNode[]
  comments?: PageFragment['comments']
  inlineStyle: NonNullable<DesignElement['inlineStyle']>
  props?: unknown
  /** A template's contents, which browsers keep apart from its children, left empty. */
  content?: PageFragment
  /** The element as written, where the reader keeps it rather than reading a layer from it. */
  html?: string
}

export type PageNode = PageElement | Extract<DesignNode, { type: 'text' }>

/** A page parsed: its `<head>`, when it has one, and the `<body>` whose elements are artboards. */
export interface PageTree {
  head: PageFragment | null
  body: PageElement
}

/** Elements that are document plumbing, never layers: kept as written, in their place. */
const KEPT_ELEMENTS = new Set(['script', 'style', 'link', 'meta', 'noscript', 'br', 'base'])

export function layerTypeFromAttribute(value: string): LayerType | null {
  const type = value.toUpperCase().replaceAll('-', '_')
  return LAYER_TYPES.find((candidate) => candidate === type) ?? null
}

/**
 * Whether an element is kept as written rather than read as a layer: document plumbing, an
 * element a script defines, a template that holds no layer's children, a type Kalka does not
 * know, or a drawing Kalka did not write. The engine decides the same in
 * `crates/kalka-engine/src/page/mod.rs`.
 */
export function isKeptElement(tagName: string, attrs: Readonly<Record<string, string>>): boolean {
  if (KEPT_ELEMENTS.has(tagName) || tagName.includes('-')) return true
  if (tagName === 'template') return !(ATTR.childrenOf in attrs)
  if (ATTR.type in attrs) return layerTypeFromAttribute(attrs[ATTR.type]) === null
  return !(ATTR.id in attrs) && tagName === 'svg'
}

type ParsedNode = DefaultTreeAdapterTypes.ChildNode
type ParsedElement = DefaultTreeAdapterTypes.Element
type ParsedTemplate = DefaultTreeAdapterTypes.Template

function isTemplate(element: ParsedElement): element is ParsedTemplate {
  return element.tagName === 'template' && 'content' in element
}

function isElement(node: ParsedNode): node is ParsedElement {
  return 'tagName' in node
}

function fragmentOf(nodes: readonly ParsedNode[], keepAll: boolean): PageFragment {
  const children: PageNode[] = []
  const comments: Array<[number, string]> = []
  for (const node of nodes) {
    if (node.nodeName === '#comment' && 'data' in node) comments.push([children.length, node.data])
    else if (node.nodeName === '#text' && 'value' in node)
      children.push({ type: 'text', text: node.value })
    else if (isElement(node)) children.push(elementOf(node, keepAll))
  }
  return comments.length > 0 ? { children, comments } : { children }
}

const JSONText = v.pipe(v.string(), v.parseJson())

function elementOf(node: ParsedElement, keepAll: boolean): PageElement {
  // The HTML standard and browsers spell this SVG element in camel case; parse5's table lacks it.
  if (node.namespaceURI === parse5HTML.NS.SVG && node.tagName === 'fedropshadow')
    node.tagName = 'feDropShadow'
  const valueOf = (name: string) => node.attrs.find((attr) => attr.name === name)?.value
  const propsText = valueOf(ATTR.props)
  const props = propsText === undefined ? undefined : v.safeParse(JSONText, propsText)
  // The style and valid props are handed over parsed, as the engine does.
  const handed = (name: string) => name === 'style' || (name === ATTR.props && props?.success)
  const attrs = Object.fromEntries(
    node.attrs.filter((attr) => !handed(attr.name)).map((attr) => [attr.name, attr.value])
  )
  const template = isTemplate(node) ? node : null
  const inlineStyle = parseStyleDeclarations(valueOf('style'))
  const element: PageElement = {
    type: 'element',
    tagName: node.tagName,
    attrs,
    inlineStyle,
    ...(props?.success ? { props: props.output } : {}),
    ...fragmentOf(template ? [] : node.childNodes, false)
  }
  if (template) element.content = fragmentOf(template.content.childNodes, false)
  if (keepAll || isKeptElement(node.tagName, attrs)) element.html = serializeOuter(node)
  return element
}

/** The page as parse5 reads it, where the engine cannot run. */
function parseInJavaScript(html: string): PageTree {
  // A byte order mark belongs to the encoding, as `TextDecoder` and the engine take it.
  const parsed = parse(html.startsWith('\uFEFF') ? html.slice(1) : html)
  const htmlElement = parsed.childNodes.find(
    (node): node is ParsedElement => isElement(node) && node.tagName === 'html'
  )
  const part = (name: string) =>
    htmlElement?.childNodes.find(
      (node): node is ParsedElement => isElement(node) && node.tagName === name
    )
  const head = part('head')
  const body = part('body')
  if (!body) throw new Error('A page has no <body>')
  return { head: head ? fragmentOf(head.childNodes, true) : null, body: elementOf(body, false) }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPageTree(value: unknown): value is PageTree {
  return (
    isRecord(value) &&
    (value.head === null || isRecord(value.head)) &&
    isRecord(value.body) &&
    value.body.type === 'element' &&
    Array.isArray(value.body.children)
  )
}

const decoder = new TextDecoder()
const encoder = new TextEncoder()

/**
 * A page's HTML parsed as a browser parses it, by the Rust engine where it runs and by parse5
 * otherwise; both give the same tree. Every element of `<head>`, and every element the reader
 * keeps as written, carries its markup.
 */
export function parsePage(html: string | Uint8Array, engine = true): PageTree {
  const parsed = engine
    ? parseKalkaPage(typeof html === 'string' ? encoder.encode(html) : html, {
        type: ATTR.type,
        id: ATTR.id,
        childrenOf: ATTR.childrenOf,
        props: ATTR.props,
        layerTypes: LAYER_TYPES
      })
    : undefined
  if (parsed === undefined)
    return parseInJavaScript(typeof html === 'string' ? html : decoder.decode(html))
  if (!isPageTree(parsed)) throw new Error('The engine answered with something other than a page')
  return parsed
}
