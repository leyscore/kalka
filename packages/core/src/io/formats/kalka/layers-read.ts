import {
  applyLayerStyle,
  applyLayerText,
  type ClassRule,
  type DesignStyleDeclaration,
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
import { ATTR, STYLES_FILE, TOKENS_CSS_FILE, type LayerType } from './constants'
import {
  isKeptElement,
  layerTypeFromAttribute,
  parsePage,
  type PageElement,
  type PageFragment,
  type PageNode
} from './page-tree'
import type { Residual } from './residual'

export interface ReadLayersOptions {
  /**
   * The fields to set after the CSS: the props a page saved when opening it, or, when saving,
   * what the CSS failed to give back, which the writer then saves.
   */
  residual: (node: SceneNode, element: PageElement) => Residual | null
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

/** Elements of a page's `<head>` that Kalka writes itself, and so does not keep. */
const OWN_HEAD_LINKS = new Set(
  [PROJECT_FONTS_STYLESHEET, TOKENS_CSS_FILE, STYLES_FILE].map((path) => pageRelativePath(path))
)

function isOwnHeadElement(element: PageElement): boolean {
  const { attrs } = element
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

function isElement(node: PageNode): node is PageElement {
  return node.type === 'element'
}

/** The type a layer element has without a `data-kalka-type`, as the writer leaves it out. */
export function impliedLayerType(tagName: string): LayerType {
  if (tagName === 'span') return 'TEXT'
  if (tagName === 'svg') return 'VECTOR'
  if (tagName === 'section') return 'SECTION'
  return 'FRAME'
}

/** What a hand-written element becomes: text when it holds only text, otherwise a frame. */
function handWrittenType(element: PageElement): LayerType | null {
  // An SVG drawn by hand has no geometry Kalka reads yet.
  if (element.tagName === 'svg') return null
  const onlyText = element.children.every(
    (child) => !isElement(child) || INLINE_TAGS.has(child.tagName)
  )
  return TEXT_TAGS.has(element.tagName) && onlyText ? 'TEXT' : 'FRAME'
}

function layerType(element: PageElement): LayerType | null {
  const { attrs } = element
  if (ATTR.type in attrs) return layerTypeFromAttribute(attrs[ATTR.type])
  if (ATTR.id in attrs) return impliedLayerType(element.tagName)
  return handWrittenType(element)
}

/** The markup a kept element is written back as, which the parsed page holds. */
function keptHTML(element: PageElement): string {
  if (element.html === undefined) throw new Error(`A kept <${element.tagName}> lost its markup`)
  return element.html
}

/** A child of a page's element, or a comment among them. */
type PageItem = PageNode | { comment: string }

/** A parent's children with its comments back in their places, in document order. */
function* inOrder(fragment: PageFragment): Generator<PageItem> {
  const comments = fragment.comments ?? []
  let next = 0
  for (const [index, child] of fragment.children.entries()) {
    while (next < comments.length && comments[next][0] <= index)
      yield { comment: comments[next++][1] }
    yield child
  }
  while (next < comments.length) yield { comment: comments[next++][1] }
}

function defaultName(type: NodeType, element: PageElement, node: SceneNode): string {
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
  keepHead(head: PageFragment | null, page: SceneNode): void {
    if (!head) return
    for (const child of inOrder(head)) {
      const html = keptMarkup(child)
      if (html === null || ('type' in child && isElement(child) && isOwnHeadElement(child)))
        continue
      this.place(page).kept.push({ html, after: null, inHead: true })
    }
  }

  readChildren(items: Iterable<PageItem>, parent: SceneNode): void {
    for (const child of items) {
      if (!('type' in child) || !isElement(child)) {
        const html = keptMarkup(child)
        if (html !== null) this.place(parent).kept.push({ html, after: this.place(parent).after })
        continue
      }
      if (child.tagName === 'template' && ATTR.childrenOf in child.attrs) {
        const ownerId = child.attrs[ATTR.childrenOf]
        const owner = ownerId ? this.graph.getNode(ownerId) : undefined
        if (owner && child.content) this.readChildren(inOrder(child.content), owner)
        continue
      }
      // A title or head out of place is the browser's to drop, as it does.
      if (child.tagName === 'title' || child.tagName === 'head') continue
      if (isKeptElement(child.tagName, child.attrs)) {
        const place = this.place(parent)
        place.kept.push({ html: keptHTML(child), after: place.after })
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
      if (node && place.kept.length > 0)
        this.graph.setNodeFieldsRaw(id, { keptHTML: [...node.keptHTML, ...place.kept] })
    }
    this.places.clear()
  }

  private readElement(element: PageElement, parent: SceneNode): string | null {
    const { attrs } = element
    const type = layerType(element)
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

    const design = element
    const style = cascadedStyle(this.options.classRules ?? [], attrs.class, design.inlineStyle)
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
    const residual = this.options.residual(node, element)
    if (residual) Object.assign(node, residual)

    const created = this.graph.adoptNode(node, parent.id)
    // A text layer's elements are its runs; an SVG's are its drawing.
    if (type !== 'TEXT' && element.tagName !== 'svg') this.readChildren(inOrder(element), created)
    return created.id
  }
}

/** A comment, or an element, as written; null for text between elements, which is layout. */
function keptMarkup(node: PageItem): string | null {
  if (!('type' in node)) return `<!--${node.comment}-->`
  return isElement(node) ? keptHTML(node) : null
}

/**
 * Reads a page's HTML into layers on `page`: each element a layer, its CSS read by dom-css, its
 * `data-kalka-*` attributes the editor data CSS has no place for. Elements written by hand, without
 * those attributes, become new layers.
 */
export function readPageLayers(
  graph: SceneGraph,
  page: SceneNode,
  html: string | Uint8Array,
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
  html: string | Uint8Array,
  options: ReadLayersOptions
): Generator<void, void> {
  const reader = new LayerReader(graph, options)
  const { head, body } = parsePage(html)
  reader.keepHead(head, page)
  for (const child of inOrder(body)) {
    reader.readChildren([child], page)
    yield
  }
  reader.finish()
}
