import {
  animationKeyframesCSS,
  answerColorScheme,
  colorSchemeCSS,
  CLIP_CSS,
  encodedImageDataURL,
  FRAME_CSS,
  giveRoom,
  imageDataURL,
  LAYER_ID_ATTR,
  layersByElement,
  mediaURL,
  offlineCSS,
  STILL_CSS,
  takeOffline,
  UNTRANSFORMED_CSS,
  type ColorScheme
} from '@kalka/dom-css/export'
import {
  WRITTEN_ELEMENT_ATTR,
  WRITTEN_BARE_BODY_CSS,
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

const PAGE_STYLE_ATTR = 'data-kalka-page'

/** An image the code names; inside the data URL of an SVG file its colon is encoded. */
const IMAGE_REFERENCE = /kalka-image(:|%3A)([0-9A-Za-z_-]+)/g
const IMAGE_ATTRIBUTES = ['src', 'srcset', 'poster', 'href', 'xlink:href', 'style']

/** SVG elements whose content is only drawn where another refers to it. */
const UNDRAWN = 'defs, symbol, clipPath, mask, pattern, marker'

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
  | { in: 'presenter'; rem: number; scheme: ColorScheme }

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
  const scheme = showing.in === 'presenter' ? showing.scheme : 'light'
  for (const part of [page, ...roots]) {
    takeOffline(part)
    answerColorScheme(part, scheme)
    rewriteSheets(part, (css) => colorSchemeCSS(offlineCSS(css), scheme))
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
    bare.textContent = WRITTEN_BARE_BODY_CSS
    page.head.append(bare)
  }
  return { page, root }
}

function takeAttributes(from: Element, to: Element): void {
  for (const name of to.getAttributeNames()) to.removeAttribute(name)
  for (const { name, value } of from.attributes) to.setAttribute(name, value)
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
  if (written.root !== page.body) giveRoom(written.root)
  return true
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
