import { fromUint8Array } from 'js-base64'

import { computeContentBounds, vectorElement } from '@kalka/core/io'
import {
  animationKeyframesCSS,
  ARTBOARD_CSP,
  ARTBOARD_CSS,
  artboardAttributes,
  artboardMarkup,
  escapeAttribute,
  sceneNodeToDesignDocument
} from '@kalka/dom-css/export'
import { OWN_BACKGROUND_ATTR, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { stillClips } from './clips'
import { artboardOrigin, type ArtboardFontFace, type ArtboardInk } from './frame'
import { writtenPage } from './written'

/** A standalone page that draws some layers exactly as their artboards do, for a raster export. */
export interface RasterDocument {
  html: string
  /** The page's size in CSS pixels, before any export scale. */
  width: number
  height: number
}

/** A face as a `@font-face` rule that carries its file, for a page that loads nothing. */
export function fontFaceCSS(face: ArtboardFontFace): string {
  const data = fromUint8Array(new Uint8Array(face.data))
  const range = face.unicodeRange ? `;unicode-range:${face.unicodeRange}` : ''
  return `@font-face{font-family:${JSON.stringify(face.family)};src:url(data:font/ttf;base64,${data});font-weight:${face.weight};font-style:${face.style}${range}}`
}

const NO_INK: ArtboardInk = { top: 0, right: 0, bottom: 0, left: 0 }

/** The rules embedding the faces that `html` names. */
function usedFontCSS(html: string, fonts: readonly ArtboardFontFace[]): string {
  return fonts
    .filter((face) => html.includes(face.family))
    .map(fontFaceCSS)
    .join('')
}

/** An artboard drawn from its code, as a page of its own with room for `ink` around it. */
function writtenDocument(
  graph: SceneGraph,
  artboard: SceneNode,
  fonts: readonly ArtboardFontFace[],
  ink: ArtboardInk,
  plays: boolean
): string | null {
  const written = writtenPage(graph, artboard, document, { in: 'frame', plays })
  if (!written) return null
  stillClips(written.page, graph)
  const root = written.page.documentElement
  root.setAttribute(OWN_BACKGROUND_ATTR, '')
  root.style.padding = `${ink.top}px ${ink.right}px ${ink.bottom}px ${ink.left}px`
  const html = root.outerHTML
  const head = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${ARTBOARD_CSP}"><style>${usedFontCSS(html, fonts)}</style>`
  return `<!doctype html>${html.replace('<head>', () => `<head>${head}`)}`
}

/**
 * Lays `nodeIds` out on one page sized to what they draw, shadows and strokes included, each at
 * its place relative to the others. Layers are projected as the canvas projects them and written
 * as the HTML it builds as DOM, without a document of their own that would wait for the garbage
 * collector; fonts and images are inlined, and the artboard CSP keeps the page off the network.
 * Only fonts the layers name are embedded.
 */
export function rasterDocument(
  graph: SceneGraph,
  nodeIds: readonly string[],
  fonts: readonly ArtboardFontFace[],
  /** Device pixels to a CSS pixel the page is captured at; hairline strokes draw for it. */
  scale?: number,
  /** Whether layers play their animations, as in a video of them, or are drawn at rest. */
  plays = false
): RasterDocument | null {
  const bounds = computeContentBounds(graph, [...nodeIds])
  if (!bounds) return null
  const width = Math.max(1, Math.ceil(bounds.maxX - bounds.minX))
  const height = Math.max(1, Math.ceil(bounds.maxY - bounds.minY))

  const only = nodeIds.length === 1 ? graph.getNode(nodeIds[0]) : undefined
  if (only?.written) {
    const position = artboardOrigin(graph, only)
    const left = position.x - bounds.minX
    const top = position.y - bounds.minY
    const html = writtenDocument(
      graph,
      only,
      fonts,
      {
        top,
        left,
        right: width - left - only.width,
        bottom: height - top - only.height
      },
      plays
    )
    if (html) return { html, width, height }
  }

  let body = ''
  for (const id of nodeIds) {
    const node = graph.getNode(id)
    const page = node?.written ? writtenDocument(graph, node, fonts, NO_INK, plays) : null
    if (node && page) {
      const { x, y } = artboardOrigin(graph, node)
      body += `<iframe srcdoc="${escapeAttribute(page)}" style="position:absolute;border:0;left:${x - bounds.minX}px;top:${y - bounds.minY}px;width:${Math.max(1, node.width)}px;height:${Math.max(1, node.height)}px"></iframe>`
      continue
    }
    const projected = sceneNodeToDesignDocument(graph, id, {
      includeSourceIds: false,
      tokens: false,
      vectorElement,
      derivedSizes: true,
      hairlineScale: scale
    }).children.at(0)
    if (!node || projected?.type !== 'element') continue
    // As in its artboard: a layer that hugs its content keeps its own width.
    const attrs = artboardAttributes(node, projected)
    const style = attrs.get('style') ?? ''
    // A nested layer is placed by its parent; here its box below places it instead.
    attrs.set('style', `${style}position:relative;left:0;top:0;right:auto;bottom:auto;margin:0;`)
    // The box its artboard iframe would be, placed relative to the export's bounds.
    const position = artboardOrigin(graph, node)
    body += `<div style="position:absolute;left:${position.x - bounds.minX}px;top:${position.y - bounds.minY}px;width:${Math.max(1, node.width)}px;height:${Math.max(1, node.height)}px">${artboardMarkup(node, projected, attrs)}</div>`
  }

  const keyframes = plays ? animationKeyframesCSS(body) : ''
  const css = ARTBOARD_CSS + usedFontCSS(body, fonts) + keyframes
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${ARTBOARD_CSP}"><style>${css}</style></head><body style="position:relative;width:${width}px;height:${height}px">${body}</body></html>`
  return { html, width, height }
}
