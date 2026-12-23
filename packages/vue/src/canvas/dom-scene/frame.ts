import type { BrowserFontFace } from '@kalka/core/text'
import { ARTBOARD_SANDBOX, artboardSrcdoc } from '@kalka/dom-css/export'
import { changesBetween, openedElements, type SceneGraph, type SceneNode } from '@kalka/scene-graph'
import { getNodeWorldBounds } from '@kalka/scene-graph/coordinate'
import {
  computeDescendantVisualBounds,
  effectOverflow,
  nodeVisualBounds,
  strokeOverflow,
  unionVisualBounds
} from '@kalka/scene-graph/geometry'
import type { Vector } from '@kalka/scene-graph/primitives'

export function createArtboardFrame(ownerDocument: Document, nodeId: string): HTMLIFrameElement {
  const frame = ownerDocument.createElement('iframe')
  frame.setAttribute('sandbox', ARTBOARD_SANDBOX)
  frame.setAttribute('aria-hidden', 'true')
  frame.setAttribute('tabindex', '-1')
  frame.dataset.kalkaArtboard = nodeId
  // A design draws in light colors whatever the editor's theme. The frame states the same color
  // scheme as its document: when they differ, browsers paint the frame opaque, and a frame
  // without fills would show white instead of the canvas.
  frame.style.cssText =
    'position:absolute;left:0;top:0;border:0;margin:0;padding:0;background:transparent;pointer-events:none;overflow:hidden;color-scheme:light'
  frame.srcdoc = artboardSrcdoc()
  return frame
}

export type ArtboardFontFace = BrowserFontFace

/** How far, in whole pixels, a layer draws past each side of its box. */
export interface ArtboardInk {
  top: number
  right: number
  bottom: number
  left: number
}

const CLIPPING_TYPES = new Set<SceneNode['type']>(['FRAME', 'COMPONENT', 'INSTANCE'])

/**
 * Where a top-level layer's box sits before it turns, which is where its element is laid out:
 * CSS turns the element about its center, or a line about its start, as the layer does. The
 * absolute position is where the turned box's corner lands instead.
 */
export function artboardOrigin(graph: SceneGraph, node: SceneNode): Vector {
  const parent = node.parentId ? graph.getAbsolutePosition(node.parentId) : { x: 0, y: 0 }
  return { x: parent.x + node.x, y: parent.y + node.y }
}

/**
 * What a top-level layer draws outside its box: strokes centred on or outside the edge,
 * arrowheads, shadows and blurs, and the children of a layer that does not clip them. A frame
 * that clips is measured alone, without walking what it holds.
 */
export function artboardInk(graph: SceneGraph, node: SceneNode): ArtboardInk {
  const origin = artboardOrigin(graph, node)
  const position = (id: string) => (id === node.id ? origin : graph.getAbsolutePosition(id))
  const drawnLayer = (id: string) => {
    const layer = graph.getNode(id)
    return layer && openedElements(graph).layers.has(id) ? { ...layer, visible: true } : layer
  }
  const drawn =
    CLIPPING_TYPES.has(node.type) && node.clipsContent
      ? nodeVisualBounds(node, position)
      : computeDescendantVisualBounds([node.id], drawnLayer, position)
  // Visual bounds turn every layer about its center; a line turns about where it starts.
  const box = getNodeWorldBounds({ ...node, ...origin })
  const effects = effectOverflow(node.effects)
  const stroke = strokeOverflow(node.strokes, node.strokeCap, node.vectorNetwork)
  const bounds = unionVisualBounds(drawn, {
    minX: box.x - stroke - effects.left,
    minY: box.y - stroke - effects.top,
    maxX: box.x + box.width + stroke + effects.right,
    maxY: box.y + box.height + stroke + effects.bottom
  })
  if (!bounds) return { top: 0, right: 0, bottom: 0, left: 0 }
  const reach = (value: number) => Math.max(0, Math.ceil(value - 1e-6))
  return {
    top: reach(origin.y - bounds.minY),
    right: reach(bounds.maxX - origin.x - node.width),
    bottom: reach(bounds.maxY - origin.y - node.height),
    left: reach(origin.x - bounds.minX)
  }
}

/** Lengths in shares of the window's width. */
const WINDOW_LENGTH = /\d(?:[sld]?v(?:w|i|min|max))\b/i

/**
 * The ink of an artboard as its iframe can show it. The iframe is the window of a page drawn from
 * its code: one made wider for what sticks out would take the page past its rules for a phone,
 * which then sticks out for good. Such a page is cut at its sides instead.
 */
function frameInk(graph: SceneGraph, node: SceneNode): ArtboardInk {
  const ink = artboardInk(graph, node)
  const beside = ink.left + ink.right
  const { written, width } = node
  if (!written || beside === 0) return ink
  const isSame =
    !WINDOW_LENGTH.test(written.html) && !changesBetween(written, width, width + beside)
  return isSame ? ink : { ...ink, left: 0, right: 0 }
}

/** Where an artboard's iframe sits, in canvas units, and how far it reaches past the layer. */
export interface ArtboardFrameBox {
  x: number
  y: number
  width: number
  height: number
  ink: ArtboardInk
}

/**
 * The box an artboard's iframe takes: the layer's box, grown by as far as the layer draws past
 * it. Its snapshot and placeholder take the same box.
 */
export function artboardFrameBox(graph: SceneGraph, node: SceneNode): ArtboardFrameBox {
  const position = artboardOrigin(graph, node)
  const ink = frameInk(graph, node)
  return {
    x: position.x - ink.left,
    y: position.y - ink.top,
    width: Math.max(1, node.width) + ink.left + ink.right,
    height: Math.max(1, node.height) + ink.top + ink.bottom,
    ink
  }
}

/** Places an element absolutely over `box`, touching only what differs. */
export function placeBox(element: HTMLElement, box: ArtboardFrameBox): void {
  const style = element.style
  const left = `${box.x}px`
  const top = `${box.y}px`
  const width = `${box.width}px`
  const height = `${box.height}px`
  if (style.left !== left) style.left = left
  if (style.top !== top) style.top = top
  if (style.width !== width) style.width = width
  if (style.height !== height) style.height = height
}

/**
 * Sizes and places an artboard's iframe from the layer's geometry. The iframe reaches past the
 * layer's box as far as the layer draws, and its body is padded by as much, so the layer still
 * sits at its own position: a document clips what lies outside it. Returns the box.
 */
export function placeArtboardFrame(
  frame: HTMLIFrameElement | null,
  doc: Document | null,
  graph: SceneGraph,
  node: SceneNode
): ArtboardFrameBox {
  const box = artboardFrameBox(graph, node)
  if (frame) placeBox(frame, box)
  // A page drawn from its code keeps its `body` as it is, and the padding goes around it.
  const body = node.written ? doc?.documentElement : doc?.body
  if (!body) return box
  const { ink } = box
  const padding = `${ink.top}px ${ink.right}px ${ink.bottom}px ${ink.left}px`
  if (body.style.padding !== padding) body.style.padding = padding
  return box
}

/**
 * Adds a font to an artboard's own font set. Each iframe is a document of its own: fonts the
 * editor loaded are not visible in it until added there, through its own `FontFace`.
 */
const TOKENS_STYLE_ATTR = 'data-kalka-tokens'

/** Replaces the variables stylesheet of an artboard document. */
export function setArtboardTokens(doc: Document, css: string): void {
  let style = doc.head.querySelector<HTMLStyleElement>(`style[${TOKENS_STYLE_ATTR}]`)
  if (!style) {
    style = doc.createElement('style')
    style.setAttribute(TOKENS_STYLE_ATTR, '')
    doc.head.append(style)
  }
  style.textContent = css
}

/** Where the browser reads each font file from, made once: the files live as long as the app. */
const fontURLs = new WeakMap<ArtboardFontFace['data'], string>()

function fontURL(data: ArtboardFontFace['data']): string {
  let url = fontURLs.get(data)
  if (!url) {
    url = URL.createObjectURL(new Blob([data]))
    fontURLs.set(data, url)
  }
  return url
}

/**
 * Adds a font to an artboard document, by address: the browser reads the file only for an
 * artboard whose text uses it, and its `loadingdone` then tells a laid-out document to read its
 * boxes again. Built from its bytes, every face of every family was copied and decoded for each
 * artboard that woke, which held a pan over a large page to a few frames a second.
 */
export function addArtboardFont(doc: Document, face: ArtboardFontFace): void {
  const view = doc.defaultView
  if (!view) return
  const fontFace = new view.FontFace(face.family, `url(${JSON.stringify(fontURL(face.data))})`, {
    weight: face.weight,
    style: face.style,
    ...(face.unicodeRange ? { unicodeRange: face.unicodeRange } : {})
  })
  doc.fonts.add(fontFace)
}
