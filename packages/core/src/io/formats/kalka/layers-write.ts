import { isValid, toUint8Array } from 'js-base64'

import {
  cssClassDeclarations,
  layerProjection,
  serializeHTML,
  withClassRules,
  type DesignElement,
  type DesignNode
} from '@kalka/dom-css/export'
import type { ClassRule } from '@kalka/dom-css/import'
import {
  documentCSSClasses,
  PROJECT_FONTS_STYLESHEET,
  SceneGraph,
  type KeptHTML,
  type SceneNode,
  type Vector
} from '@kalka/scene-graph'
import { computeImageHash } from '@kalka/scene-graph/images'

import { vectorElement } from '#core/io/formats/html/vectors'

import { imageFilePath, imageSourceResolver, imagesByContent, pageRelativePath } from './assets'
import { ATTR, STYLES_FILE, TOKENS_CSS_FILE } from './constants'
import { impliedLayerType, readPageLayerSteps, type ReadLayersOptions } from './layers-read'
import { layerResidual } from './residual'
import { encodeValue } from './values'

/** What every page of one save shares. */
export interface PageWriteContext {
  /** Hidden layers, which the page keeps with a `hidden` attribute. */
  hidden: ReadonlySet<string>
  /** Saved image hashes by the hash of their bytes, to name images SVG drawings embed. */
  imagesByContent: ReadonlyMap<string, string>
  /** The class rules `styles.css` holds, which layers with those classes rely on. */
  classRules: readonly ClassRule[]
}

export function pageWriteContext(graph: SceneGraph): PageWriteContext {
  const hidden = new Set<string>()
  for (const node of graph.nodesSetting('visible')) if (!node.visible) hidden.add(node.id)
  const classRules = documentCSSClasses(graph).map((cssClass) => ({
    name: cssClass.name,
    declarations: cssClassDeclarations(cssClass)
  }))
  return { hidden, imagesByContent: imagesByContent(graph.images), classRules }
}

function typeAttribute(type: SceneNode['type']): string {
  return type.toLowerCase().replaceAll('_', '-')
}

function styleText(style: DesignElement['inlineStyle']): string | undefined {
  const declarations = Object.entries(style ?? {})
    .filter(([, value]) => value !== '')
    .map(([property, value]) => `${property}: ${value}`)
  return declarations.length > 0 ? declarations.join('; ') : undefined
}

/** A `data:` image as the folder's file for it, when the document holds that image. */
function imageReference(
  graph: SceneGraph,
  context: PageWriteContext,
  value: string
): string | undefined {
  const marker = ';base64,'
  const at = value.indexOf(marker)
  if (!value.startsWith('data:image/') || at === -1) return undefined
  const base64 = value.slice(at + marker.length)
  if (!isValid(base64)) return undefined
  const hash = context.imagesByContent.get(computeImageHash(toUint8Array(base64)))
  const bytes = hash === undefined ? undefined : graph.images.get(hash)
  return hash !== undefined && bytes ? pageRelativePath(imageFilePath(hash, bytes)) : undefined
}

/** The attributes a layer's element carries: editor data first, then what draws it. */
function layerAttributes(node: SceneNode, element: DesignElement): Record<string, string> {
  const attrs: Record<string, string> = { [ATTR.id]: node.id }
  if (impliedLayerType(element.tagName) !== node.type) attrs[ATTR.type] = typeAttribute(node.type)
  attrs[ATTR.name] = node.name
  if (node.locked) attrs[ATTR.locked] = ''
  if (node.internalOnly) attrs[ATTR.internal] = ''
  if (node.sharedStyleType && node.source.id) attrs[ATTR.styleId] = node.source.id
  if (!node.visible) attrs.hidden = ''
  for (const [name, value] of Object.entries(element.attrs))
    if (name !== 'data-kalka-node-id' && !(name in attrs)) attrs[name] = value
  const style = styleText(element.inlineStyle)
  if (style) attrs.style = style
  return attrs
}

class PageProjector {
  /** Each layer's element, for the props of a layer printed inside another element's markup. */
  readonly elements = new Map<string, DesignElement>()
  /** The markup each element writes back among its children, as the layer kept it. */
  readonly kept = new Map<DesignElement, readonly KeptHTML[]>()

  private readonly projection: ReturnType<typeof layerProjection>

  constructor(
    private readonly graph: SceneGraph,
    private readonly context: PageWriteContext
  ) {
    this.projection = layerProjection(graph, {
      includeSourceIds: false,
      vectorElement,
      shown: context.hidden,
      internal: true,
      // Props keep which layers are masks; CSS drawn from them would read back as the layers' own.
      masks: false,
      // Props keep the fills; a tile's CSS read back would stay on the layer as its own.
      tiles: false
    })
  }

  /** Lets go of the elements projected so far, once their markup is written. */
  forget(): void {
    this.elements.clear()
    this.kept.clear()
  }

  /** A layer and its subtree, followed by a template of the children its SVG drawing hides. */
  project(nodeId: string): DesignNode[] {
    // `styles.css` holds the class rules; a layer's style keeps what is its own.
    const projected = withClassRules(this.graph, this.projection(nodeId)).children
    return projected.flatMap((node) => this.decorate(node))
  }

  private decorate(node: DesignNode): DesignNode[] {
    if (node.type === 'text') return [node]
    const layer = node.sourceSceneNode
    const element: DesignElement = {
      ...node,
      attrs: { ...node.attrs },
      children: node.children.flatMap((child) => this.decorate(child))
    }
    for (const name of ['src', 'href', 'xlink:href']) {
      const value = element.attrs[name]
      const reference = value && imageReference(this.graph, this.context, value)
      if (reference) element.attrs[name] = reference
    }
    if (!layer) return [element]
    element.attrs = layerAttributes(layer, element)
    element.inlineStyle = undefined
    this.elements.set(layer.id, element)
    if (layer.keptHTML.length > 0) this.kept.set(element, layer.keptHTML)
    // An SVG drawing has no room for child layers: they follow it in an inert template.
    if (element.tagName !== 'svg' || layer.type === 'TEXT' || layer.childIds.length === 0)
      return [element]
    const template: DesignElement = {
      type: 'element',
      tagName: 'template',
      attrs: { [ATTR.childrenOf]: layer.id },
      children: layer.childIds.flatMap((id) => this.project(id))
    }
    return [element, template]
  }
}

/** HTML has no null character: reading one gives U+FFFD, so the text leaves it out. */
function withoutNull(value: string): string {
  return value.includes('\0') ? value.replaceAll('\0', '') : value
}

function escapeText(value: string): string {
  return withoutNull(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

/** An attribute in the quotes that keep it readable: JSON reads best in single quotes. */
function attribute(name: string, value: string): string {
  const kept = withoutNull(value)
  if (kept === '') return ` ${name}`
  if (kept.includes('"') && !kept.includes("'"))
    return ` ${name}='${kept.replaceAll('&', '&amp;')}'`
  return ` ${name}="${kept.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"`
}

function openTag(element: DesignElement): string {
  const attrs = Object.entries(element.attrs)
    .map(([name, value]) => attribute(name, value))
    .join('')
  return `<${element.tagName}${attrs}>`
}

const VOID_ELEMENTS = new Set(['img', 'br', 'hr', 'input'])

/** The markup an element writes back among its children, by the layer it follows. */
type KeptMarkup = ReadonlyMap<DesignElement, readonly KeptHTML[]>

/** Where a layer's opening tag ends in a printed page: its line, and the index of its `>`. */
interface TagEnd {
  line: number
  at: number
}

/** What printing a page shares: the kept markup, and where each layer's opening tag ends. */
interface Printing {
  kept: KeptMarkup
  tagEnds: Map<string, TagEnd>
}

/** Whether an element's children are layers, each printed on its own line. */
function holdsLayers(element: DesignElement, kept: KeptMarkup): boolean {
  if (kept.has(element)) return true
  return element.children.some(
    (child) =>
      child.type === 'element' &&
      (child.sourceSceneNode !== undefined || child.tagName === 'template')
  )
}

/**
 * Children with the kept markup among them: each piece after the layer it followed, before
 * them all when it came first, and at the end when that layer is gone.
 */
function printChildren(
  children: readonly DesignNode[],
  kept: readonly KeptHTML[],
  depth: number,
  lines: string[],
  printing: Printing
): void {
  const ids = new Set(children.flatMap((child) => layerOf(child) ?? []))
  const print = (piece: KeptHTML) => lines.push(`${'  '.repeat(depth)}${piece.html}`)
  for (const piece of kept) if (piece.after === null) print(piece)
  printLayers(children, kept, depth, lines, printing)
  for (const piece of kept) if (piece.after !== null && !ids.has(piece.after)) print(piece)
}

const layerOf = (child: DesignNode) =>
  child.type === 'element' ? child.sourceSceneNode?.id : undefined

/** Children, each followed by the kept markup that came after it. */
function printLayers(
  children: readonly DesignNode[],
  kept: readonly KeptHTML[],
  depth: number,
  lines: string[],
  printing: Printing
): void {
  const indent = '  '.repeat(depth)
  for (const child of children) {
    printNode(child, depth, lines, printing)
    const id = layerOf(child)
    if (!id) continue
    for (const piece of kept) if (piece.after === id) lines.push(`${indent}${piece.html}`)
  }
}

function printNode(node: DesignNode, depth: number, lines: string[], printing: Printing): void {
  if (node.type === 'text') return
  const { kept } = printing
  const indent = '  '.repeat(depth)
  const open = openTag(node)
  // A layer printed here starts its line; one inside markup printed on one line is not recorded.
  const layer = node.sourceSceneNode
  if (layer)
    printing.tagEnds.set(layer.id, { line: lines.length, at: indent.length + open.length - 1 })
  if (VOID_ELEMENTS.has(node.tagName)) {
    lines.push(`${indent}${open}`)
    return
  }
  // Text runs and SVG drawings stay on one line: whitespace in them is content.
  if (!holdsLayers(node, kept)) {
    const content = serializeHTML({ type: 'document', children: node.children })
    lines.push(`${indent}${open}${content}</${node.tagName}>`)
    return
  }
  lines.push(`${indent}${open}`)
  printChildren(node.children, kept.get(node) ?? [], depth + 1, lines, printing)
  lines.push(`${indent}</${node.tagName}>`)
}

/** The lines of `<head>` that come before the page's own links. */
const HEAD_START = 5

/** A page's lines up to its first layer. */
function pageStart(page: SceneNode): string[] {
  return [
    '<!doctype html>',
    '<html>',
    '<head>',
    '  <meta charset="utf-8">',
    `  <title>${escapeText(page.name)}</title>`,
    `  <link rel="stylesheet" href="${pageRelativePath(TOKENS_CSS_FILE)}">`,
    `  <link rel="stylesheet" href="${pageRelativePath(STYLES_FILE)}">`,
    ...page.keptHTML.filter((piece) => piece.inHead).map((piece) => `  ${piece.html}`),
    '</head>',
    `<body${attribute(ATTR.page, page.id)}>`
  ]
}

/** A page's lines after its last layer, the last one empty so the page ends with a line break. */
const PAGE_END = ['</body>', '</html>', '']

/**
 * Each layer's props put in the printed lines as its last attribute, where printing the element
 * with the attribute added would place it; false, changing nothing, when a layer with props was
 * printed inside other markup and has no opening tag of its own to patch.
 */
function addProps(
  lines: string[],
  tagEnds: ReadonlyMap<string, TagEnd>,
  props: ReadonlyMap<string, string>
): boolean {
  for (const id of props.keys()) if (!tagEnds.has(id)) return false
  for (const [id, json] of props) {
    const end = tagEnds.get(id) as TagEnd
    const line = lines[end.line]
    lines[end.line] = `${line.slice(0, end.at)}${attribute(ATTR.props, json)}${line.slice(end.at)}`
  }
  return true
}

/** The page's first lines with the document's fonts linked, so a browser opening it draws them. */
function withFonts(lines: string[]): string[] {
  lines.splice(
    HEAD_START,
    0,
    `  <link rel="stylesheet" href="${pageRelativePath(PROJECT_FONTS_STYLESHEET)}">`
  )
  return lines
}

function descendantCount(graph: SceneGraph, node: SceneNode): number {
  return graph.countDescendants(node.id)
}

/** Where each artboard of a page sits on the canvas, which `project.json` keeps. */
export function artboardPositions(graph: SceneGraph, page: SceneNode): Map<string, Vector> {
  return new Map(graph.getChildren(page.id).map((child) => [child.id, { x: child.x, y: child.y }]))
}

/**
 * A page as HTML: each layer an element with the CSS dom-css projects for it, and the fields
 * that CSS cannot hold in `data-kalka-props`. Which fields those are is found by reading the page
 * back exactly as opening it does, so what the HTML holds and what the props add always agree.
 */
export function writePageHTML(
  graph: SceneGraph,
  page: SceneNode,
  context: PageWriteContext
): string {
  const steps = writePageSteps(graph, page, context)
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
  }
}

/**
 * Layers written and read back together. Artboards are taken until they hold this many, so a
 * page of thousands of them does not hold them all at once, nor parse as many documents.
 */
const LAYERS_AT_ONCE = 2000

/**
 * `writePageHTML` in steps, one after each artboard projected and each read back, so a caller
 * on the page's thread can let a frame through in between. The graph must not change between
 * two steps: the page is checked against the layers as they are when it ends.
 *
 * Artboards are written a few at a time, their layers let go once their markup is checked: kept
 * until the page's end, those of 100,000 layers took two gigabytes while a version was written.
 */
export function* writePageSteps(
  graph: SceneGraph,
  page: SceneNode,
  context: PageWriteContext
): Generator<void, string> {
  const projector = new PageProjector(graph, context)
  const readBack = {
    artboards: artboardPositions(graph, page),
    classRules: context.classRules,
    resolveImage: imageSourceResolver(graph.images)
  }
  const kept = page.keptHTML.filter((piece) => !piece.inHead)
  const keptWhere = (matches: (after: string | null) => boolean) =>
    kept.filter((piece) => matches(piece.after)).map((piece) => `  ${piece.html}`)

  const start = pageStart(page)
  const parts = [
    ...(graph.fonts.size > 0 ? withFonts(start) : start),
    ...keptWhere((after) => after === null)
  ]
  const printed = new Set<string>()
  let written = 0
  let layers: DesignNode[] = []
  for (const [index, id] of page.childIds.entries()) {
    layers.push(...projector.project(id))
    yield
    if (projector.elements.size < LAYERS_AT_ONCE && index < page.childIds.length - 1) continue
    for (const layer of layers) printed.add(layerOf(layer) ?? '')
    const batch = yield* writeLayers(graph, page, layers, kept, projector, readBack)
    parts.push(...batch.lines)
    written += batch.count
    layers = []
    projector.forget()
  }
  const expected = descendantCount(graph, page)
  if (written !== expected)
    throw new Error(`Page "${page.name}" kept ${written} of its ${expected} layers`)
  parts.push(...keptWhere((after) => after !== null && !printed.has(after)), ...PAGE_END)
  return parts.join('\n')
}

/** The lines of some of a page's top layers, with their props, and how many layers they hold. */
function* writeLayers(
  graph: SceneGraph,
  page: SceneNode,
  layers: readonly DesignNode[],
  kept: readonly KeptHTML[],
  projector: PageProjector,
  readBack: Omit<ReadLayersOptions, 'residual'>
): Generator<void, { lines: string[]; count: number }> {
  const print = (tagEnds: Printing['tagEnds']) => {
    const lines: string[] = []
    printLayers(layers, kept, 1, lines, { kept: projector.kept, tagEnds })
    return lines
  }
  const tagEnds: Printing['tagEnds'] = new Map()
  const lines = print(tagEnds)

  const scratch = new SceneGraph()
  const scratchPage = scratch.createNodeWithId(page.id, 'CANVAS', scratch.rootId, {
    name: page.name
  })
  const props = new Map<string, string>()
  const html = `<!doctype html><html><head></head><body>${lines.join('\n')}</body></html>`
  yield* readPageLayerSteps(scratch, scratchPage, html, {
    ...readBack,
    residual: (read) => {
      const original = graph.getNode(read.id)
      if (!original) throw new Error(`A page wrote a layer it does not have: ${read.id}`)
      const residual = layerResidual(original, read)
      if (residual) props.set(read.id, JSON.stringify(encodeValue(residual)))
      return residual
    }
  })
  const count = descendantCount(scratch, scratchPage)
  if (addProps(lines, tagEnds, props)) return { lines, count }
  for (const [id, json] of props) {
    const element = projector.elements.get(id)
    if (element) element.attrs[ATTR.props] = json
  }
  return { lines: print(new Map()), count }
}
