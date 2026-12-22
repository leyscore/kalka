import {
  ARTBOARD_CSS,
  artboardAttributes,
  sceneNodeToDesignDocument,
  type VectorElementRenderer
} from '@kalka/dom-css/export'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import type { Size } from '@kalka/scene-graph/primitives'

import { buildNode, patchAttributes } from './build'
import { stillClips } from './clips'
import { artboardFrameBox, type ArtboardFontFace, type ArtboardFrameBox } from './frame'
import { fontFaceCSS } from './raster'
import { SNAPSHOT_MAX_PIXELS } from './tiers'
import { rewriteSheets, writtenPage } from './written'

const SVG_NS = 'http://www.w3.org/2000/svg'
const XHTML_NS = 'http://www.w3.org/1999/xhtml'

/** How many device pixels a snapshot takes per canvas unit: the zoom's, within its budget. */
export function snapshotScale(
  box: { width: number; height: number },
  zoom: number,
  pixelRatio: number,
  maxPixels = SNAPSHOT_MAX_PIXELS
): number {
  const wanted = Math.max(zoom * pixelRatio, 1e-3)
  const area = box.width * box.height
  if (area <= 0) return wanted
  return Math.min(wanted, Math.sqrt(maxPixels / area))
}

export interface SnapshotSource {
  graph: SceneGraph
  nodeId: string
  fonts: readonly ArtboardFontFace[]
  vectorElement?: VectorElementRenderer
  fontFallbacks?: readonly string[]
}

/** The rules embedding each face, kept for the files they were made from. */
export class EmbeddedFonts {
  private readonly rules = new WeakMap<ArrayBuffer, string>()

  ruleFor(face: ArtboardFontFace): string {
    let rule = this.rules.get(face.data)
    if (!rule) {
      rule = fontFaceCSS(face)
      this.rules.set(face.data, rule)
    }
    return rule
  }
}

export interface SnapshotImage {
  /** An SVG document that draws the artboard as its iframe would. */
  svg: string
  /** Its size in device pixels. */
  width: number
  height: number
  /**
   * The size of the window the page in it is laid out for, when that is not its size in pixels:
   * the `@media` rules and viewport units of a page drawn from its code read it.
   */
  window?: { width: number; height: number }
}

/** The size of an SVG image's own root font, which `rem` reads there instead of the page's. */
const ROOT_FONT_SIZE = /(?:^|[},\s])(?:html|:root)[^{}]*\{[^{}]*?font-size:\s*([^;}!]+)/

/** The `html` element of a page an artboard was written as, to embed in an SVG image. */
function writtenHTML(
  { graph, fonts }: SnapshotSource,
  node: SceneNode,
  box: ArtboardFrameBox,
  embedded: EmbeddedFonts,
  owner: Document
): { html: Element; fontSize: string | undefined } | null {
  const page = writtenPage(graph, node, owner)?.page
  if (!page) return null
  stillClips(page, graph)
  const html = page.documentElement
  const { ink } = box
  html.style.cssText += `;display:block;box-sizing:border-box;width:${box.width}px;height:${box.height}px;padding:${ink.top}px ${ink.right}px ${ink.bottom}px ${ink.left}px`
  let fontSize: string | undefined
  rewriteSheets(page, (css) => {
    fontSize = ROOT_FONT_SIZE.exec(css)?.[1] ?? fontSize
    // Inside the image the root is the SVG, so the page's own is only its `html`.
    return css.replaceAll(':root', 'html')
  })
  const markup = html.outerHTML
  const faces = page.createElement('style')
  faces.textContent = fonts
    .filter((face) => markup.includes(face.family))
    .map((face) => embedded.ruleFor(face))
    .join('')
  page.head.append(faces)
  return { html, fontSize }
}

/** Wraps an XHTML `html` element of a box's size in an SVG image. */
function svgAround(doc: Document, html: Element, box: ArtboardFrameBox, size: Size): SVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('width', String(size.width))
  svg.setAttribute('height', String(size.height))
  svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`)
  const foreign = doc.createElementNS(SVG_NS, 'foreignObject')
  foreign.setAttribute('width', String(box.width))
  foreign.setAttribute('height', String(box.height))
  foreign.append(html)
  svg.append(foreign)
  return svg
}

/**
 * An artboard as a standalone SVG image: its layers built by the same projection and DOM builder
 * as its iframe, in a `foreignObject` the size of the iframe, with the fonts its text names
 * embedded. The browser draws it as it draws the iframe; an image loads nothing, so images and
 * fonts are inlined, as the projection already inlines images.
 */
export function snapshotImage(
  source: SnapshotSource,
  scale: number,
  fonts: EmbeddedFonts,
  ownerDocument: Document = document
): SnapshotImage | null {
  const { graph, nodeId } = source
  const node = graph.getNode(nodeId)
  if (!node) return null
  const box = artboardFrameBox(graph, node)
  const width = Math.max(1, Math.round(box.width * scale))
  const height = Math.max(1, Math.round(box.height * scale))
  const doc = ownerDocument.implementation.createHTMLDocument('')
  const written = node.written ? writtenHTML(source, node, box, fonts, ownerDocument) : null
  if (written) {
    const svg = svgAround(doc, written.html, box, box)
    if (written.fontSize) svg.style.fontSize = written.fontSize
    const { width: windowWidth, height: windowHeight } = box
    return {
      svg: new XMLSerializer().serializeToString(svg),
      width,
      height,
      window: { width: windowWidth, height: windowHeight }
    }
  }
  const projected = sceneNodeToDesignDocument(graph, nodeId, {
    includeSourceIds: false,
    tokens: false,
    vectorElement: source.vectorElement,
    derivedSizes: true,
    fontFallbacks: source.fontFallbacks
  }).children.at(0)
  if (projected?.type !== 'element') return null
  const built = buildNode(doc, projected)
  if (!(built instanceof Element)) return null
  patchAttributes(built, artboardAttributes(node, projected))

  const html = doc.createElementNS(XHTML_NS, 'html')
  const head = doc.createElementNS(XHTML_NS, 'head')
  const style = doc.createElementNS(XHTML_NS, 'style')
  const body = doc.createElementNS(XHTML_NS, 'body')
  body.setAttribute(
    'style',
    `width:${box.width}px;height:${box.height}px;padding:${box.ink.top}px ${box.ink.right}px ${box.ink.bottom}px ${box.ink.left}px`
  )
  body.append(built)
  const markup = new XMLSerializer().serializeToString(body)
  const used = source.fonts.filter((face) => markup.includes(face.family))
  style.textContent = ARTBOARD_CSS + used.map((face) => fonts.ruleFor(face)).join('')
  head.append(style)
  html.append(head, body)

  const svg = svgAround(doc, html, box, { width, height })
  return { svg: new XMLSerializer().serializeToString(svg), width, height }
}

const EMBEDDED_FONT_SOURCE = /src:url\((data:font\/[^)]+)\)/g
/** How long an image takes to load the fonts it embeds once it has decoded. */
const EMBEDDED_FONTS_SETTLE_MS = 300

/** The fonts the page's images have already loaded, which a new image then finds loaded. */
const loadedFonts = new Set<string>()

function fontKey(source: string): string {
  return `${source.length}:${source.slice(-48)}`
}

async function decodedImage(url: string, image: SnapshotImage): Promise<HTMLImageElement> {
  const { width, height } = image.window ?? image
  const element = new Image(width, height)
  element.decoding = 'async'
  element.src = url
  await element.decode()
  return element
}

/** An image drawn at another size than its own, sharp: an SVG has no pixels of its own. */
function scaled(element: HTMLImageElement, { width, height }: SnapshotImage): HTMLCanvasElement {
  const canvas = element.ownerDocument.createElement('canvas')
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d')?.drawImage(element, 0, 0, width, height)
  return canvas
}

/** Draws a snapshot image into a bitmap; null when the browser could not. */
export async function rasterizeSnapshot(image: SnapshotImage): Promise<ImageBitmap | null> {
  const url = URL.createObjectURL(new Blob([image.svg], { type: 'image/svg+xml' }))
  try {
    let element = await decodedImage(url, image)
    // An image loads the fonts it embeds after it decodes, and draws text in a font still
    // loading as nothing. The first image with a font starts it loading; one decoded once it
    // has, draws with it.
    const fonts = [...image.svg.matchAll(EMBEDDED_FONT_SOURCE)].map((match) => fontKey(match[1]))
    if (fonts.some((font) => !loadedFonts.has(font))) {
      await new Promise((resolve) => {
        setTimeout(resolve, EMBEDDED_FONTS_SETTLE_MS)
      })
      for (const font of fonts) loadedFonts.add(font)
      element = await decodedImage(url, image)
    }
    return await createImageBitmap(image.window ? scaled(element, image) : element)
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}
