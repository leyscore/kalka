import {
  drawsImage,
  hasImageFilters,
  imageFilterMatrix,
  type Fill,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import {
  blendModeToCSS,
  fillLayerToCSS,
  fillToCSS,
  type FieldCSS
} from '@kalka/scene-graph/css-model'
import { cropTransform, imageTileSize } from '@kalka/scene-graph/images'

import type { DesignStyleDeclaration } from '../types'
import { encodedImageDataURL, imageDataURL } from './data-url'
import { serializeNode } from './html'
import { patternTile } from './patterns'
import type { VectorElementRenderer } from './projection'
import { svgElement, thousandths } from './svg'
import { defaultTagForNode } from './tags'

/** A picture as CSS places it in a background. */
interface PicturePlace {
  size: string
  position: string
  repeat: 'repeat' | 'no-repeat'
}

/** One fill as a layer of a CSS background. */
interface BackgroundLayer extends PicturePlace {
  image: string
  blend: string
}

/** Moves the picture of an `<img>` out of its box, where its background draws it instead. */
const PICTURE_ASIDE: DesignStyleDeclaration = {
  'object-fit': 'none',
  'object-position': '-100000px 0'
}

const CENTERED = { position: 'center', repeat: 'no-repeat' } as const
const WHOLE_BOX: PicturePlace = { size: '100% 100%', position: '0 0', repeat: 'no-repeat' }

const pixels = (x: number, y: number) => `${thousandths(x)}px ${thousandths(y)}px`

/** A tiled image: repeated at its own size times the paint's scale from the layer's corner. */
function tiledPlace(fill: Fill, bytes: Uint8Array): PicturePlace | undefined {
  const size = fill.imageScaleMode === 'TILE' ? imageTileSize(fill, bytes) : null
  if (!size) return undefined
  return { size: pixels(size.width, size.height), position: '0 0', repeat: 'repeat' }
}

/**
 * A cropped image: the paint's transform maps the layer onto the part of the image it shows, so
 * the whole image is the layer's size divided by that part, moved to put the part in place. CSS
 * has no place for a turned or flipped crop, which {@link retouchedPicture} draws.
 */
function croppedPlace(fill: Fill, layer: SceneNode): PicturePlace | undefined {
  const crop = fill.imageScaleMode === 'CROP' ? fill.imageTransform : undefined
  if (!crop || crop.m00 <= 0 || crop.m11 <= 0) return undefined
  if (Math.abs(crop.m01) > 1e-6 || Math.abs(crop.m10) > 1e-6) return undefined
  const width = layer.width / crop.m00
  const height = layer.height / crop.m11
  return {
    size: pixels(width, height),
    position: pixels(-crop.m02 * width, -crop.m12 * height),
    repeat: 'no-repeat'
  }
}

/** How a picture lies in an SVG file of its own. */
interface PictureInFile {
  /** On the file: its size when the picture is placed in the layer's pixels. */
  file?: Record<string, string>
  /** On the picture. */
  picture: Record<string, string | number>
}

/**
 * The picture over the whole of its file, which has no size of its own, so `preserveAspectRatio`
 * fits it to whatever box the background gives it.
 */
const filling = (preserveAspectRatio: string): PictureInFile => ({
  picture: { width: '100%', height: '100%', preserveAspectRatio }
})

/** A turned or flipped crop, in a file that stands for the layer and stretches with it. */
function turnedCrop(fill: Fill, { width, height }: SceneNode): PictureInFile | undefined {
  const crop = cropTransform(fill, { width, height })
  if (!crop) return undefined
  // A rounded slope would show on a wide layer, so these keep every digit.
  const matrix = [crop.m00, crop.m10, crop.m01, crop.m11, crop.m02, crop.m12]
  return {
    file: { viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none' },
    picture: {
      width,
      height,
      preserveAspectRatio: 'none',
      transform: `matrix(${matrix.join(' ')})`
    }
  }
}

/**
 * The picture as an SVG file that fades, adjusts or turns it, which a CSS background cannot do to
 * one of its layers.
 */
function retouchedPicture(fill: Fill, bytes: Uint8Array, lies: PictureInFile): string {
  const adjusted = hasImageFilters(fill.filters)
  const matrix = adjusted ? imageFilterMatrix(fill.filters).map(thousandths).join(' ') : ''
  const filter = svgElement('filter', { id: 'f', 'color-interpolation-filters': 'sRGB' }, [
    svgElement('feColorMatrix', { type: 'matrix', values: matrix })
  ])
  // The picture's name stands in for its bytes, which are encoded once however often it is drawn.
  const picture = svgElement('image', {
    href: 'PICTURE',
    ...lies.picture,
    opacity: thousandths(fill.opacity),
    ...(adjusted && { filter: 'url(#f)' })
  })
  const file = svgElement(
    'svg',
    { xmlns: 'http://www.w3.org/2000/svg', ...lies.file },
    adjusted ? [filter, picture] : [picture]
  )
  const markup = encodeURIComponent(serializeNode(file))
  return `url("data:image/svg+xml,${markup.replace('PICTURE', () => encodedImageDataURL(bytes))}")`
}

/** An image paint's picture, or null when the document does not hold it. */
function imageLayer(graph: SceneGraph, layer: SceneNode, fill: Fill): BackgroundLayer | null {
  const bytes = fill.imageHash ? graph.images.get(fill.imageHash) : undefined
  if (!bytes) return null
  const blend = blendModeToCSS(fill.blendMode) ?? 'normal'
  const fits = fill.imageScaleMode === 'FIT'
  const place = tiledPlace(fill, bytes) ?? croppedPlace(fill, layer)
  const turned = place ? undefined : turnedCrop(fill, layer)
  if (turned || fill.opacity < 1 || hasImageFilters(fill.filters)) {
    const fit = fits ? 'xMidYMid meet' : 'xMidYMid slice'
    const image = retouchedPicture(fill, bytes, turned ?? filling(place ? 'none' : fit))
    return { image, blend, ...(place ?? WHOLE_BOX) }
  }
  const image = `url("${imageDataURL(bytes)}")`
  return { image, blend, ...(place ?? { ...CENTERED, size: fits ? 'contain' : 'cover' }) }
}

function backgroundLayer(
  graph: SceneGraph,
  layer: SceneNode,
  fill: Fill,
  vectorElement: VectorElementRenderer | undefined
): BackgroundLayer | null {
  if (drawsImage(fill)) return imageLayer(graph, layer, fill)
  const blend = blendModeToCSS(fill.blendMode) ?? 'normal'
  if (fill.type === 'PATTERN') {
    const tile = vectorElement && patternTile(graph, layer, fill, vectorElement)
    return tile ? { ...tile, position: '0 0', repeat: 'repeat', blend } : null
  }
  const image = fillLayerToCSS(fill, layer.width, layer.height)
  return image ? { image, size: 'auto', position: '0 0', repeat: 'repeat', blend } : null
}

/** A property's value for each layer, or the one value they all have. */
function perLayer(layers: readonly BackgroundLayer[], property: keyof BackgroundLayer): string {
  const values = layers.map((layer) => layer[property])
  return values.every((value) => value === values[0]) ? values[0] : values.join(', ')
}

/** Layers from the top down, as CSS lists them. */
function background(layers: readonly BackgroundLayer[]): DesignStyleDeclaration {
  return {
    'background-image': layers.map(({ image }) => image).join(', '),
    'background-size': perLayer(layers, 'size'),
    'background-position': perLayer(layers, 'position'),
    'background-repeat': perLayer(layers, 'repeat'),
    // Fills start at the layer's corner, under a border drawing an inside stroke too.
    'background-origin': 'border-box',
    ...(layers.some(({ blend }) => blend !== 'normal') && {
      'background-blend-mode': layers.map(({ blend }) => blend).join(', ')
    })
  }
}

const isShown = ({ visible }: { visible: boolean }) => visible

/** An opacity taken down by a share, also one a variable gives. */
function faded(opacity: string | undefined, share: number): string {
  if (opacity === undefined) return String(thousandths(share))
  const value = Number(opacity)
  return Number.isNaN(value)
    ? `calc(${opacity} * ${thousandths(share)})`
    : String(thousandths(value * share))
}

/**
 * What an `<img>` drawing one picture needs beside its `object-fit`: a tiled or cropped picture,
 * which that cannot place, is its background. A faded paint fades the element, unless there is a
 * border or an effect that has to keep its strength.
 */
function lonePicture(
  graph: SceneGraph,
  layer: SceneNode,
  fill: Fill,
  style: DesignStyleDeclaration
): DesignStyleDeclaration | undefined {
  const fades = fill.opacity < 1
  const bare = !layer.strokes.some(isShown) && !layer.effects.some(isShown)
  const opacity = fades && bare ? { opacity: faded(style.opacity, fill.opacity) } : undefined
  // The element's own `filter` has the adjustments.
  const paint = {
    ...fill,
    filters: undefined,
    blendMode: undefined,
    opacity: bare ? 1 : fill.opacity
  }
  const picture = imageLayer(graph, layer, paint)
  if (!picture) return opacity
  const placedByFit = picture.position === CENTERED.position
  return placedByFit ? opacity : { ...background([picture]), ...PICTURE_ASIDE, ...opacity }
}

export interface PaintLayersOptions {
  css: FieldCSS
  /** What the layer's fields give already, before what this adds. */
  style: DesignStyleDeclaration
  /** Whether the layer's element is an `<img>`; told by the layer when left out. */
  isPicture?: boolean
  /** Draws the layers patterns repeat; without it patterns are left out. */
  vectorElement?: VectorElementRenderer
}

/**
 * The background of a layer whose fills the CSS table cannot write, since they draw a picture or
 * another layer: every visible fill as a background layer, Figma's bottom-to-top order reversed to
 * CSS's top-to-bottom, over the solid color at the bottom if there is one. Undefined for a layer
 * the table, or an `<img>` with its `object-fit`, draws whole.
 */
export function paintLayers(
  graph: SceneGraph,
  layer: SceneNode,
  { css, style, vectorElement, isPicture = defaultTagForNode(layer) === 'img' }: PaintLayersOptions
): DesignStyleDeclaration | undefined {
  const shown = layer.fills.filter(isShown)
  if (isPicture && shown.length === 1 && drawsImage(shown[0]))
    return lonePicture(graph, layer, shown[0], style)

  const drawn = shown.map((fill) => ({
    fill,
    layer: backgroundLayer(graph, layer, fill, vectorElement)
  }))
  if (
    !drawn.some(
      ({ fill, layer: drawing }) => drawing && (drawsImage(fill) || fill.type === 'PATTERN')
    )
  )
    return undefined
  const bottom = shown[0] === layer.fills[0] && !blendModeToCSS(shown[0].blendMode)
  const color = bottom ? fillToCSS(shown[0]) : undefined
  const layers = (color ? drawn.slice(1) : drawn).flatMap(({ layer: drawing }) => drawing ?? [])
  return {
    'background-color': color ? css('fills/0/color', color) : 'transparent',
    ...background(layers.toReversed()),
    ...(isPicture && drawn[0].layer && PICTURE_ASIDE)
  }
}
