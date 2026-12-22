import {
  patternSource,
  patternTileCopies,
  patternTileLayout,
  type Fill,
  type SceneGraph,
  type SceneNode,
  drawsImage
} from '@kalka/scene-graph'
import { blendModeToCSS, fillLayerToCSS } from '@kalka/scene-graph/css-model'
import { imageTileSize } from '@kalka/scene-graph/images'

import type { DesignStyleDeclaration } from '../types'
import { imageDataURL } from './data-url'
import type { VectorElementRenderer } from './projection'
import { svgElement, svgImage, thousandths } from './svg'

interface BackgroundLayer {
  image: string
  size: string
  position: string
  blend: string
}

/**
 * One pattern fill as a background layer: a tile drawing its source layer, from the SVG export,
 * at each place the tile holds a copy, repeated from the layer's top left corner.
 */
function patternLayer(
  graph: SceneGraph,
  node: SceneNode,
  fill: Fill,
  vectorElement: VectorElementRenderer
): BackgroundLayer | null {
  const source = patternSource(graph, node, fill)
  if (!source) return null
  // The source draws wherever a pattern repeats it, hidden or not, as Figma's sources usually are.
  const drawn = vectorElement(graph, { ...source, visible: true, opacity: 1, rotation: 0 })
  if (drawn?.tagName !== 'svg') return null
  const layout = patternTileLayout(source, fill)
  const width = thousandths(layout.rect.width)
  const height = thousandths(layout.rect.height)
  if (Math.min(width, height) <= 0) return null
  const copy = svgElement('svg', { ...drawn.attrs, overflow: 'visible' }, drawn.children)
  const copies = patternTileCopies(source, layout).map(({ x, y }) => {
    const transform = `translate(${thousandths(x)} ${thousandths(y)}) scale(${thousandths(layout.scale)})`
    return svgElement('g', { transform }, [copy])
  })
  const group = svgElement('g', {}, copies)
  if (fill.opacity < 1) group.attrs.opacity = String(thousandths(fill.opacity))
  return {
    image: svgImage({ left: 0, top: 0, width, height }, group),
    size: `${width}px ${height}px`,
    position: '0 0',
    blend: blendModeToCSS(fill.blendMode) ?? 'normal'
  }
}

/**
 * The background of a layer with a pattern fill, which the CSS table cannot write since the tile
 * draws another layer: every visible fill as a background layer, Figma's bottom-to-top order
 * reversed to CSS's top-to-bottom. Undefined for a layer without a pattern fill it can draw.
 */
export function patternBackground(
  graph: SceneGraph,
  node: SceneNode,
  vectorElement: VectorElementRenderer | undefined
): DesignStyleDeclaration | undefined {
  if (!vectorElement) return undefined
  const fills = node.fills.filter((fill) => fill.visible && !drawsImage(fill))
  if (!fills.some((fill) => fill.type === 'PATTERN')) return undefined
  const layers: BackgroundLayer[] = []
  let patterned = false
  for (const fill of fills) {
    if (fill.type === 'PATTERN') {
      const layer = patternLayer(graph, node, fill, vectorElement)
      if (layer) layers.push(layer)
      patterned ||= layer !== null
      continue
    }
    const image = fillLayerToCSS(fill, node.width, node.height)
    if (image) {
      const blend = blendModeToCSS(fill.blendMode) ?? 'normal'
      layers.push({ image, size: 'auto', position: '0 0', blend })
    }
  }
  if (!patterned) return undefined
  layers.reverse()
  const style: DesignStyleDeclaration = {
    'background-color': 'transparent',
    'background-image': layers.map((layer) => layer.image).join(', '),
    'background-size': layers.map((layer) => layer.size).join(', '),
    'background-position': layers.map((layer) => layer.position).join(', '),
    'background-repeat': 'repeat',
    // Tiles start at the layer's corner, under a border drawing an inside stroke too.
    'background-origin': 'border-box'
  }
  if (layers.some((layer) => layer.blend !== 'normal')) {
    style['background-blend-mode'] = layers.map((layer) => layer.blend).join(', ')
  }
  return style
}

/**
 * A tiled image fill as the background of its `<img>`: the image repeated at its own size times
 * the paint's scale from the layer's corner. The element's own picture, which CSS cannot repeat,
 * is moved out of its box. Undefined for a layer whose first fill is not a tiled image.
 */
export function tiledImageStyle(
  graph: SceneGraph,
  node: SceneNode
): DesignStyleDeclaration | undefined {
  const fill = node.fills.at(0)
  if (!fill || !drawsImage(fill) || fill.imageScaleMode !== 'TILE' || !fill.visible)
    return undefined
  const bytes = fill.imageHash ? graph.images.get(fill.imageHash) : undefined
  const size = bytes && imageTileSize(fill, bytes)
  if (!bytes || !size) return undefined
  return {
    'background-image': `url("${imageDataURL(bytes)}")`,
    'background-size': `${thousandths(size.width)}px ${thousandths(size.height)}px`,
    'background-repeat': 'repeat',
    'background-origin': 'border-box',
    'object-fit': 'none',
    'object-position': '-100000px 0'
  }
}

/**
 * A cropped image fill as the background of its `<img>`, which `object-fit` cannot crop: the
 * paint's transform maps the layer onto the part of the image it shows, so the whole image is the
 * layer's size divided by that part, moved to put the part in place. A rotated crop keeps its
 * stretched picture. Undefined for a layer whose first fill is not a cropped image.
 */
export function croppedImageStyle(
  graph: SceneGraph,
  node: SceneNode
): DesignStyleDeclaration | undefined {
  const fill = node.fills.at(0)
  if (!fill || !drawsImage(fill) || fill.imageScaleMode !== 'CROP' || !fill.visible)
    return undefined
  const transform = fill.imageTransform
  const bytes = fill.imageHash ? graph.images.get(fill.imageHash) : undefined
  if (!transform || !bytes || transform.m00 <= 0 || transform.m11 <= 0) return undefined
  if (Math.abs(transform.m01) > 1e-6 || Math.abs(transform.m10) > 1e-6) return undefined
  const width = node.width / transform.m00
  const height = node.height / transform.m11
  return {
    'background-image': `url("${imageDataURL(bytes)}")`,
    'background-size': `${thousandths(width)}px ${thousandths(height)}px`,
    'background-position': `${thousandths(-transform.m02 * width)}px ${thousandths(-transform.m12 * height)}px`,
    'background-repeat': 'no-repeat',
    'background-origin': 'border-box',
    'object-fit': 'none',
    'object-position': '-100000px 0'
  }
}
