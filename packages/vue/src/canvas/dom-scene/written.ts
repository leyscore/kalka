import {
  animationKeyframesCSS,
  encodedImageDataURL,
  imageDataURL,
  LAYER_ID_ATTR,
  mediaURL,
  offlineCSS,
  takeOffline
} from '@kalka/dom-css/export'
import {
  WRITTEN_ELEMENT_ATTR,
  WRITTEN_PAGE_CSS,
  writtenMarkup,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { inertPage, openShadowRoots } from './inert-page'

/**
 * An artboard written as HTML, drawn from that code rather than from its layers: the browser
 * reads the page its author wrote, `:hover`, `@media` and pseudo-elements included. Its layers
 * are tied to the elements they stand for, so they are found, selected and measured as others.
 */

/** What another site shows is not in the design; a tint says that something goes there. */
const EMPTY_EMBED_CSS = ':where(iframe,object){background:rgb(128 128 128/.16)}'

/** The canvas's frame around a page is as tall as the page, so nothing in it scrolls. */
const FRAME_CSS = `html{overflow:hidden!important;color-scheme:light}${EMPTY_EMBED_CSS}`

/** What moves is shown where it comes to rest. */
const STILL_CSS =
  '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;animation-iteration-count:1!important;transition:none!important}'

/** An artboard that is one element of its page leaves out the box of the `body` around it. */
const BARE_BODY_CSS =
  'html,body{display:block!important;width:auto!important;max-width:none!important;height:auto!important;min-height:0!important;margin:0!important;border:0!important}body{padding:0!important}'

/** A page without scripts shows the controls of any clip, asked for or not. */
const CLIP_CSS = 'video:not([controls])::-webkit-media-controls{display:none!important}'

/** Turns and scales move the boxes layout gave, which are what a layer's place and size are. */
const UNTRANSFORMED_CSS =
  ':not(svg *){transform:none!important;rotate:none!important;scale:none!important;translate:none!important}'

const PAGE_STYLE_ATTR = 'data-kalka-page'

/** An image the code names; inside the data URL of an SVG file its colon is encoded. */
const IMAGE_REFERENCE = /kalka-image(:|%3A)([0-9A-Za-z_-]+)/g
const IMAGE_ATTRIBUTES = ['src', 'srcset', 'poster', 'href', 'xlink:href', 'style']

/** SVG elements whose content is only drawn where another refers to it. */
const UNDRAWN = 'defs, symbol, clipPath, mask, pattern, marker'

function layersByElement(graph: SceneGraph, artboard: SceneNode): Map<string, string> {
  const layers = new Map<string, string>()
  const visit = (node: SceneNode) => {
    // A copy of a layer names the same element; the layer itself comes first.
    const element = String(node.writtenElement)
    if (node.writtenElement !== null && !layers.has(element)) layers.set(element, node.id)
    for (const id of node.childIds) {
      const child = graph.getNode(id)
      if (child) visit(child)
    }
  }
  visit(artboard)
  return layers
}

/** Changes the text of each style sheet in the page. */
export function rewriteSheets(page: ParentNode, change: (css: string) => string): void {
  const sheets: Iterable<Node> = page.querySelectorAll('style')
  for (const sheet of sheets) {
    const css = sheet.textContent ?? ''
    const changed = change(css)
    if (changed !== css) sheet.textContent = changed
  }
}

/** Puts the document's images where the code names them; one it cannot load is a placeholder. */
function resolveImages(page: ParentNode, graph: SceneGraph): void {
  const resolve = (text: string) =>
    text.replace(IMAGE_REFERENCE, (reference, colon: string, hash: string) => {
      const bytes = graph.images.get(hash)
      if (!bytes) return reference
      return colon === ':' ? mediaURL(bytes) : encodedImageDataURL(bytes)
    })
  for (const element of page.querySelectorAll('*'))
    for (const name of IMAGE_ATTRIBUTES) {
      const value = element.getAttribute(name)
      if (value?.includes('kalka-image')) element.setAttribute(name, resolve(value))
    }
  rewriteSheets(page, (css) => (css.includes('kalka-image') ? resolve(css) : css))
}

/**
 * Gives an `<img>` that names no picture of the document the one its layer holds, such as the
 * placeholder of a photo to come: the canvas loads nothing from the network.
 */
function fillImages(page: Document, graph: SceneGraph): void {
  for (const image of page.querySelectorAll(`img[${LAYER_ID_ATTR}]`)) {
    if (image.getAttribute('src')?.startsWith('data:')) continue
    const layer = graph.getNode(image.getAttribute(LAYER_ID_ATTR) ?? '')
    const hash = layer?.fills.find((fill) => fill.type === 'IMAGE')?.imageHash
    const bytes = hash ? graph.images.get(hash) : undefined
    image.removeAttribute('srcset')
    if (bytes) image.setAttribute('src', imageDataURL(bytes))
    else image.removeAttribute('src')
  }
}

/** Gives each element the id of its layer, and returns the one of `artboard`, if it has its own. */
function tieLayers(page: Document, graph: SceneGraph, artboard: SceneNode): Element | null {
  const layers = layersByElement(graph, artboard)
  let root: Element | null = null
  for (const element of page.querySelectorAll(`[${WRITTEN_ELEMENT_ATTR}]`)) {
    const layer = layers.get(element.getAttribute(WRITTEN_ELEMENT_ATTR) ?? '')
    element.removeAttribute(WRITTEN_ELEMENT_ATTR)
    // What a `<use>` draws is only shown by it: its own element has no place on the page.
    if (!layer || element.closest(UNDRAWN)) continue
    element.setAttribute(LAYER_ID_ATTR, layer)
    if (layer === artboard.id) root = element
  }
  return root
}

/** The `<svg>` whose layer is `root`, read from `markup` as `writtenPage` reads a page. */
export function writtenDrawing(
  owner: Document,
  graph: SceneGraph,
  root: SceneNode,
  markup: string
): Element | null {
  const Parser = owner.defaultView?.DOMParser
  if (!Parser) return null
  const page = new Parser().parseFromString(markup, 'text/html')
  inertPage(page)
  resolveImages(page, graph)
  return tieLayers(page, graph, root)
}

export interface WrittenPage {
  /** The page, in a document of its own where nothing loads. */
  page: Document
  /** The artboard's own element: the `body`, or the one element the page is about. */
  root: Element
}

/** How a page is shown: at rest on the canvas, or with what moves in it playing. */
export type PageShowing =
  | { in: 'frame'; plays: boolean }
  /** Playing in a document that is not its own, `rem` being the font size of its root. */
  | { in: 'presenter'; rem: number }

const AT_REST: PageShowing = { in: 'frame', plays: false }

const isAtRest = (showing: PageShowing) => showing.in === 'frame' && !showing.plays

function baseCSS(html: string, showing: PageShowing): string {
  if (isAtRest(showing)) return FRAME_CSS + CLIP_CSS + STILL_CSS + WRITTEN_PAGE_CSS
  // The code names the animations of the Prototype tab, and whoever plays it brings them.
  const base = WRITTEN_PAGE_CSS + animationKeyframesCSS(html)
  return showing.in === 'frame' ? FRAME_CSS + CLIP_CSS + base : base
}

/** The page an artboard was written as, each element carrying the id of its layer. */
export function writtenPage(
  graph: SceneGraph,
  artboard: SceneNode,
  owner: Document,
  showing = AT_REST
): WrittenPage | null {
  const rem = showing.in === 'presenter' ? showing.rem : undefined
  const html = artboard.written ? writtenMarkup(artboard.written, artboard.width, rem) : undefined
  const Parser = owner.defaultView?.DOMParser
  if (html === undefined || !Parser) return null
  const page = new Parser().parseFromString(html, 'text/html')
  const embeds = inertPage(page)
  const roots = openShadowRoots(page, isAtRest(showing) ? STILL_CSS : '')
  for (const root of [page, ...roots]) resolveImages(root, graph)

  let root = tieLayers(page, graph, artboard)
  if (artboard.writtenElement === null) {
    root = page.body
    root.setAttribute(LAYER_ID_ATTR, artboard.id)
  }
  if (!root) return null
  fillImages(page, graph)
  for (const part of [page, ...roots]) {
    takeOffline(part)
    rewriteSheets(part, offlineCSS)
  }
  // A clip at rest shows its first frame, once it has it.
  for (const clip of page.querySelectorAll('video')) clip.preload = 'auto'

  const style = page.createElement('style')
  style.setAttribute(PAGE_STYLE_ATTR, '')
  style.textContent = baseCSS(html, showing) + embeds
  page.head.prepend(style)
  if (root !== page.body) {
    const bare = page.createElement('style')
    bare.setAttribute(PAGE_STYLE_ATTR, '')
    bare.textContent = BARE_BODY_CSS
    page.head.append(bare)
  }
  return { page, root }
}

function takeAttributes(from: Element, to: Element): void {
  for (const name of to.getAttributeNames()) to.removeAttribute(name)
  for (const { name, value } of from.attributes) to.setAttribute(name, value)
}

/** How wide a window is for an element drawn alone, as when it was read from its page. */
const LONE_WINDOW = 1440

/** Whether an element is as wide as what is in it, up to the room it has. */
function hugsContent(element: Element, view: Window): boolean {
  const { display, float, position } = view.getComputedStyle(element)
  return (
    /^(?:inline|table)/.test(display) ||
    float !== 'none' ||
    position === 'absolute' ||
    ('computedStyleMap' in element &&
      element.computedStyleMap().get('width')?.toString() === 'fit-content')
  )
}

/**
 * Gives an element drawn alone the room of a window. Its frame is as wide as the element was, so
 * a button that says more would wrap in it, where on its page it grows. One that follows the
 * width of the room keeps the frame's.
 */
function giveRoom(doc: Document, root: Element): void {
  const view = doc.defaultView
  if (!view || !hugsContent(root, view)) return
  const at = (width: number) => {
    doc.body.style.setProperty('width', `${width}px`, 'important')
    return root.getBoundingClientRect()
  }
  const { left } = root.getBoundingClientRect()
  const follows = at(1e5).width !== at(2e5).width
  if (follows || at(LONE_WINDOW).left !== left) doc.body.style.removeProperty('width')
}

/**
 * Shows an artboard's page in its frame's document, in place of what that held, and tells
 * `register` the element of each layer. False when the engine cannot read the page.
 */
export function showWrittenPage(
  doc: Document,
  graph: SceneGraph,
  artboard: SceneNode,
  register: (id: string, element: Element) => void
): boolean {
  const written = writtenPage(graph, artboard, doc)
  if (!written) return false
  const { page } = written
  // The document starts with the canvas's stylesheet for layers, which is not the page's.
  for (const style of doc.head.querySelectorAll('style')) {
    if (style.getAttributeNames().every((name) => name === PAGE_STYLE_ATTR)) style.remove()
  }
  const styles = [...page.head.querySelectorAll('style')]
  for (const style of styles.reverse()) doc.head.prepend(doc.adoptNode(style))
  takeAttributes(page.documentElement, doc.documentElement)
  takeAttributes(page.body, doc.body)
  doc.body.replaceChildren(...[...page.body.childNodes].map((node) => doc.adoptNode(node)))
  // What a drawing animates by itself takes no notice of the page's styles.
  for (const svg of doc.querySelectorAll('svg')) svg.pauseAnimations()
  for (const element of doc.querySelectorAll(`[${LAYER_ID_ATTR}]`)) {
    const id = element.getAttribute(LAYER_ID_ATTR)
    if (id) register(id, element)
  }
  if (written.root !== page.body) giveRoom(doc, written.root)
  return true
}

/** The size of an artboard that is a whole page: as tall as what is in it. */
export function writtenPageSize(body: Element, rect: DOMRect): { width: number; height: number } {
  let bottom = rect.bottom
  for (const child of body.children) bottom = Math.max(bottom, child.getBoundingClientRect().bottom)
  return { width: rect.width, height: bottom - rect.top }
}

/** Runs `read` while nothing in a page is turned, scaled or moved. */
export function untransformed<T>(doc: Document, read: () => T): T {
  const style = doc.createElement('style')
  style.textContent = UNTRANSFORMED_CSS
  doc.head.append(style)
  try {
    return read()
  } finally {
    style.remove()
  }
}
