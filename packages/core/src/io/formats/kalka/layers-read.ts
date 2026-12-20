import { omit } from 'es-toolkit/object'
import { parse, serializeOuter, type DefaultTreeAdapterTypes } from 'parse5'

import {
  applyLayerStyle,
  applyLayerText,
  parseStyleDeclarations,
  type ClassRule,
  type DesignStyleDeclaration,
  type DesignElement,
  type DesignNode,
  type ImageSourceResolver
} from '@kalka/dom-css/import'
import {
  createDefaultNode,
  PROJECT_FONTS_STYLESHEET,
  type KeptHTML,
  type NodeType,
  type SceneGraph,
  type SceneNode,
  type Vector
} from '@kalka/scene-graph'

import { pageRelativePath } from './assets'
import { ATTR, LAYER_TYPES, STYLES_FILE, TOKENS_CSS_FILE, type LayerType } from './constants'
import type { Residual } from './residual'

type ParsedNode = DefaultTreeAdapterTypes.ChildNode
type ParsedElement = DefaultTreeAdapterTypes.Element
type ParsedParent = DefaultTreeAdapterTypes.ParentNode
type ParsedTemplate = DefaultTreeAdapterTypes.Template

export interface ReadLayersOptions {
  /**
   * The fields to set after the CSS: the props a page saved when opening it, or, when saving,
   * what the CSS failed to give back, which the writer then saves.
   */
  residual: (node: SceneNode, attrs: Readonly<Record<string, string>>) => Residual | null
  /** Where each artboard sits on the canvas, from `project.json`. */
  artboards: ReadonlyMap<string, Vector>
  resolveImage: ImageSourceResolver
  /** The class rules of `styles.css`, which apply before each element's own style. */
  classRules?: readonly ClassRule[]
}

/** The value a page's style writes to undo a class declaration the layer does not have. */
const UNSET = 'initial'

/**
 * An element's style as the cascade gives it: its classes' rules in stylesheet order, then its
 * own declarations, with the ones it undoes left out.
 */
function cascadedStyle(
  rules: readonly ClassRule[],
  classAttribute: string | undefined,
  own: DesignStyleDeclaration
): DesignStyleDeclaration {
  const names = new Set(classAttribute?.split(/\s+/))
  const style: DesignStyleDeclaration = {}
  for (const rule of rules) if (names.has(rule.name)) Object.assign(style, rule.declarations)
  Object.assign(style, own)
  return Object.fromEntries(Object.entries(style).filter(([, value]) => value !== UNSET))
}

/** Elements that are document plumbing, never layers: kept as written, in their place. */
const KEPT_ELEMENTS = new Set(['script', 'style', 'link', 'meta', 'noscript', 'br', 'base'])

/** Elements of a page's `<head>` that Kalka writes itself, and so does not keep. */
const OWN_HEAD_LINKS = new Set(
  [PROJECT_FONTS_STYLESHEET, TOKENS_CSS_FILE, STYLES_FILE].map((path) => pageRelativePath(path))
)

function isOwnHeadElement(element: ParsedElement): boolean {
  const attrs = attrsOf(element)
  if (element.tagName === 'title') return true
  if (element.tagName === 'meta') return 'charset' in attrs
  return element.tagName === 'link' && attrs.rel === 'stylesheet' && OWN_HEAD_LINKS.has(attrs.href)
}

/** Elements whose only content is text, which become text layers when written by hand. */
const TEXT_TAGS = new Set([
  'span',
  'p',
  'label',
  'strong',
  'em',
  'b',
  'i',
  'a',
  'button',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6'
])
const INLINE_TAGS = new Set(['span', 'strong', 'em', 'b', 'i', 'a', 'br', 'code', 'small'])

function isElement(node: ParsedNode): node is ParsedElement {
  return 'tagName' in node
}

function attrsOf(element: ParsedElement): Record<string, string> {
  return Object.fromEntries(element.attrs.map((attr) => [attr.name, attr.value]))
}

function isTemplate(element: ParsedElement): element is ParsedTemplate {
  return element.tagName === 'template' && 'content' in element
}

function childNodesOf(element: ParsedElement): ParsedNode[] {
  // A template's children live in its content fragment, where browsers keep them inert.
  return isTemplate(element) ? element.content.childNodes : element.childNodes
}

/** A parsed element as dom-css reads elements, run styles parsed, whitespace kept. */
function designNode(node: ParsedNode): DesignNode | null {
  if (node.nodeName === '#text' && 'value' in node) return { type: 'text', text: node.value }
  if (!isElement(node)) return null
  const attrs = attrsOf(node)
  return {
    type: 'element',
    tagName: node.tagName,
    attrs,
    inlineStyle: parseStyleDeclarations(attrs.style),
    children: node.childNodes.flatMap((child) => designNode(child) ?? [])
  }
}

function layerTypeFromAttribute(value: string): LayerType | null {
  const type = value.toUpperCase().replaceAll('-', '_')
  return LAYER_TYPES.find((candidate) => candidate === type) ?? null
}

/** The type a layer element has without a `data-kalka-type`, as the writer leaves it out. */
export function impliedLayerType(tagName: string): LayerType {
  if (tagName === 'span') return 'TEXT'
  if (tagName === 'svg') return 'VECTOR'
  if (tagName === 'section') return 'SECTION'
  return 'FRAME'
}

/** What a hand-written element becomes: text when it holds only text, otherwise a frame. */
function handWrittenType(element: ParsedElement): LayerType | null {
  // An SVG drawn by hand has no geometry Kalka reads yet.
  if (element.tagName === 'svg') return null
  const onlyText = element.childNodes.every(
    (child) => !isElement(child) || INLINE_TAGS.has(child.tagName)
  )
  return TEXT_TAGS.has(element.tagName) && onlyText ? 'TEXT' : 'FRAME'
}

/**
 * Whether an element is kept as written rather than read as a layer: document plumbing, an
 * element a script defines, or a template or drawing Kalka did not write.
 */
function isKept(element: ParsedElement): boolean {
  if (KEPT_ELEMENTS.has(element.tagName) || element.tagName.includes('-')) return true
  const attrs = attrsOf(element)
  if (element.tagName === 'template') return !(ATTR.childrenOf in attrs)
  return layerType(element, attrs) === null
}

function layerType(element: ParsedElement, attrs: Record<string, string>): LayerType | null {
  if (ATTR.type in attrs) return layerTypeFromAttribute(attrs[ATTR.type])
  if (ATTR.id in attrs) return impliedLayerType(element.tagName)
  return handWrittenType(element)
}

function defaultName(type: NodeType, element: DesignElement, node: SceneNode): string {
  if (type === 'TEXT') return node.text.slice(0, 32) || 'Text'
  return element.attrs.id || element.attrs.class || element.tagName
}

/** Where a layer's next kept markup goes: after the last child layer read so far. */
interface KeptPlace {
  after: string | null
  kept: KeptHTML[]
}

class LayerReader {
  /** Kept markup by the layer whose element holds it. */
  private readonly places = new Map<string, KeptPlace>()

  constructor(
    private readonly graph: SceneGraph,
    private readonly options: ReadLayersOptions
  ) {}

  private place(parent: SceneNode): KeptPlace {
    let place = this.places.get(parent.id)
    if (!place) {
      place = { after: null, kept: [] }
      this.places.set(parent.id, place)
    }
    return place
  }

  /** Markup a page's `<head>` adds to what Kalka writes there. */
  keepHead(head: ParsedElement | undefined, page: SceneNode): void {
    for (const child of head?.childNodes ?? []) {
      const html = keptMarkup(child)
      if (html === null || (isElement(child) && isOwnHeadElement(child))) continue
      this.place(page).kept.push({ html, after: null, inHead: true })
    }
  }

  readChildren(nodes: readonly ParsedNode[], parent: SceneNode): void {
    for (const child of nodes) {
      if (!isElement(child)) {
        const html = keptMarkup(child)
        if (html !== null) this.place(parent).kept.push({ html, after: this.place(parent).after })
        continue
      }
      if (child.tagName === 'template' && ATTR.childrenOf in attrsOf(child)) {
        const ownerId = attrsOf(child)[ATTR.childrenOf]
        const owner = ownerId ? this.graph.getNode(ownerId) : undefined
        if (owner) this.readChildren(childNodesOf(child), owner)
        continue
      }
      // A title or head out of place is the browser's to drop, as it does.
      if (child.tagName === 'title' || child.tagName === 'head') continue
      if (isKept(child)) {
        const place = this.place(parent)
        place.kept.push({ html: serializeOuter(child), after: place.after })
        continue
      }
      const id = this.readElement(child, parent)
      if (id) this.place(parent).after = id
    }
  }

  /** Gives each layer the markup kept among its children. */
  finish(): void {
    for (const [id, place] of this.places) {
      const node = this.graph.getNode(id)
      if (node && place.kept.length > 0) node.keptHTML = [...node.keptHTML, ...place.kept]
    }
    this.places.clear()
  }

  private readElement(element: ParsedElement, parent: SceneNode): string | null {
    const attrs = attrsOf(element)
    const type = layerType(element, attrs)
    if (!type) return null
    const savedId = attrs[ATTR.id]
    // A copy-pasted element repeats its id; the copy becomes a layer of its own.
    const id = savedId && !this.graph.getNode(savedId) ? savedId : null
    const node = createDefaultNode(() => id ?? '', type)
    node.visible = !('hidden' in attrs)
    node.locked = ATTR.locked in attrs
    node.internalOnly = ATTR.internal in attrs
    const styleId = attrs[ATTR.styleId]
    if (styleId) node.source.id = styleId

    const design = designNode(element)
    if (design?.type !== 'element') return null
    const style = cascadedStyle(
      this.options.classRules ?? [],
      attrs.class,
      design.inlineStyle ?? {}
    )
    applyLayerStyle(this.graph, node, design, style, {
      parent,
      resolveImage: this.options.resolveImage
    })
    if (type === 'TEXT') applyLayerText(node, design)
    node.name = attrs[ATTR.name] ?? defaultName(type, design, node)

    const artboard = parent.type === 'CANVAS' && id ? this.options.artboards.get(id) : undefined
    if (artboard) {
      node.x = artboard.x
      node.y = artboard.y
    }
    const residual = this.options.residual(node, attrs)
    if (residual) Object.assign(node, residual)

    const fields = omit(node, ['id', 'childIds', 'parentId'])
    const created = id
      ? this.graph.createNodeWithId(id, type, parent.id, fields)
      : this.graph.createNode(type, parent.id, fields)
    // A text layer's elements are its runs; an SVG's are its drawing.
    if (type !== 'TEXT' && element.tagName !== 'svg') this.readChildren(element.childNodes, created)
    return created.id
  }
}

/** A comment, or an element, as written; null for text between elements, which is layout. */
function keptMarkup(node: ParsedNode): string | null {
  if (node.nodeName === '#comment' && 'data' in node) return `<!--${node.data}-->`
  return isElement(node) ? serializeOuter(node) : null
}

/** The `<head>` and `<body>` of a page, whose elements are its artboards. */
function pageParts(html: string): { head: ParsedElement | undefined; body: ParsedParent } {
  const parsed = parse(html)
  const htmlElement = parsed.childNodes.find(
    (node): node is ParsedElement => isElement(node) && node.tagName === 'html'
  )
  const part = (name: string) =>
    htmlElement?.childNodes.find(
      (node): node is ParsedElement => isElement(node) && node.tagName === name
    )
  const body = part('body')
  if (!body) throw new Error('A page has no <body>')
  return { head: part('head'), body }
}

/**
 * Reads a page's HTML into layers on `page`: each element a layer, its CSS read by dom-css, its
 * `data-kalka-*` attributes the editor data CSS has no place for. Elements written by hand, without
 * those attributes, become new layers.
 */
export function readPageLayers(
  graph: SceneGraph,
  page: SceneNode,
  html: string,
  options: ReadLayersOptions
): void {
  for (const _ of readPageLayerSteps(graph, page, html, options));
}

/**
 * `readPageLayers` in steps, one after each of the page's top elements, so a caller on the
 * page's thread can let a frame through between two artboards of a large page.
 */
export function* readPageLayerSteps(
  graph: SceneGraph,
  page: SceneNode,
  html: string,
  options: ReadLayersOptions
): Generator<void, void> {
  const reader = new LayerReader(graph, options)
  const { head, body } = pageParts(html)
  reader.keepHead(head, page)
  for (const child of body.childNodes) {
    reader.readChildren([child], page)
    yield
  }
  reader.finish()
}
