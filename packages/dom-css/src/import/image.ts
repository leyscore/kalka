import { isValid, toUint8Array } from 'js-base64'

import {
  imageDescriptionChange,
  type Fill,
  type ImageScaleMode,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import { TRANSPARENT } from '@kalka/scene-graph/constants'
import { parseCSSColor } from '@kalka/scene-graph/css'
import {
  pickStyle,
  readLayerStyle,
  type CSSDeclarations,
  type ReadContext
} from '@kalka/scene-graph/css-model'
import { computeImageHash } from '@kalka/scene-graph/images'

import { DOM_CSS_PLUGIN_ID, IMAGE_SOURCE_URL_KEY, PHOTO_DESCRIPTION_KEY } from '../export/tags'
import type { DesignElement } from '../types'
import { photoPlaceholderSVG } from './photo-placeholder'

/** Finds an image the graph already has by the `src` of an `<img>`, giving its hash. */
export type ImageSourceResolver = (source: string) => string | null

/** The `object-fit`s that show the whole picture; with any other it covers the layer. */
const SCALE_MODES = new Map<string | undefined, ImageScaleMode>([
  ['contain', 'FIT'],
  ['scale-down', 'FIT']
])

function imageFill(imageHash: string, style: CSSDeclarations): Fill {
  const imageScaleMode = SCALE_MODES.get(pickStyle(style, 'object-fit')) ?? 'FILL'
  return {
    type: 'IMAGE',
    imageHash,
    imageScaleMode,
    color: TRANSPARENT,
    opacity: 1,
    visible: true
  }
}

function storeImage(graph: SceneGraph, bytes: Uint8Array): string {
  const hash = computeImageHash(bytes)
  graph.images.set(hash, bytes)
  return hash
}

/** The fill that draws an SVG file, once stored in the graph. */
export function svgImageFill(graph: SceneGraph, markup: string): Fill {
  return imageFill(storeImage(graph, new TextEncoder().encode(markup)), {})
}

/**
 * The bytes in a Base64 `data:` URL. Null for any other URL, and for Base64 that is damaged: that
 * costs an import one picture and not all of it.
 */
function embeddedBytes(url: string): Uint8Array | null {
  const embedded = /^data:[^,]*;base64,/.exec(url)
  if (!embedded) return null
  const encoded = url.slice(embedded[0].length)
  return isValid(encoded) ? toUint8Array(encoded) : null
}

/** Notes something about an element on its layer, for an export to write back. */
function remember(layer: SceneNode, key: string, value: string): void {
  layer.pluginData = [...layer.pluginData, { pluginId: DOM_CSS_PLUGIN_ID, key, value }]
}

/** Draws what stands in for a photo still to be made, at the size its place has. */
function drawPhotoPlaceholder(
  graph: SceneGraph,
  layer: SceneNode,
  style: CSSDeclarations,
  { tagName, layoutBox: box }: DesignElement,
  description: string
): void {
  const markup = photoPlaceholderSVG({
    description,
    width: box?.width || undefined,
    height: box?.height || undefined,
    ink: parseCSSColor(pickStyle(style, 'color'))
  })
  layer.fills = [svgImageFill(graph, markup)]
  const name = description.trim()
  if (name && layer.name === tagName) layer.name = name
}

/**
 * Fills the layer of an `<img>` with its picture, when that is in the URL or `resolveImage` knows
 * it. The URL of any other is kept for export. `data-photo` describes a photo to be made: with no
 * picture there yet, or only the placeholder of an earlier export, one is drawn.
 */
function readImage(
  graph: SceneGraph,
  layer: SceneNode,
  style: CSSDeclarations,
  element: DesignElement,
  resolveImage: ImageSourceResolver | undefined
): void {
  if ('alt' in element.attrs)
    layer.pluginData = imageDescriptionChange(layer, element.attrs.alt).pluginData
  const source = 'src' in element.attrs ? element.attrs.src : ''
  if ('data-photo' in element.attrs) {
    const description = element.attrs['data-photo']
    remember(layer, PHOTO_DESCRIPTION_KEY, description)
    if (!source || source.startsWith('data:image/svg+xml')) {
      drawPhotoPlaceholder(graph, layer, style, element, description)
      return
    }
  }
  if (!source) return
  const known = resolveImage?.(source)
  const bytes = known ? null : embeddedBytes(source)
  const hash = known || (bytes && storeImage(graph, bytes))
  if (hash) layer.fills = [imageFill(hash, style)]
  else remember(layer, IMAGE_SOURCE_URL_KEY, source)
}

export interface ElementStyleContext {
  /** The element styled. Gradients are scaled to its box, and an `<img>` has its picture. */
  element?: DesignElement
  resolveImage?: ImageSourceResolver
  projected?: ReadContext['projected']
}

/** Reads CSS onto a layer: what the shared mapping knows, and what the element itself adds. */
export function readElementStyle(
  graph: SceneGraph,
  layer: SceneNode,
  style: CSSDeclarations,
  { element, resolveImage, projected }: ElementStyleContext = {}
): void {
  readLayerStyle(layer, style, { box: element?.layoutBox, projected })
  if (layer.type !== 'TEXT' && element?.tagName.toLowerCase() === 'img')
    readImage(graph, layer, style, element, resolveImage)
}
