import type { VectorNetwork, WindingRule } from '@kalka/scene-graph'
import type { Size } from '@kalka/scene-graph/primitives'

/** A stroke as an SVG writes it: its paint, its width, and the names of its ends and corners. */
export interface PathStroke {
  paint: string
  width: number
  linecap: string
  linejoin: string
  /** The lengths of its dashes and gaps, for a stroke with some. */
  dashes?: number[]
}

/** A path of an icon at the icon's size, with paints as its SVG writes them, null for none. */
export interface IconPath {
  vectorNetwork: VectorNetwork
  fill: string | null
  stroke: PathStroke | null
}

export interface IconData {
  /** The icon's set and its name there, as in `prefix:name`. */
  prefix: string
  name: string
  width: number
  height: number
  paths: IconPath[]
}

/** The box an icon is drawn in; an icon without one has its set's. */
type IconBox = Partial<Size>

export interface IconifyIconEntry extends IconBox {
  /** The markup inside the icon's `<svg>`. */
  body: string
}

/** Icons of one set, as the Iconify API sends them. */
export interface IconifyResponse extends IconBox {
  prefix: string
  icons: Partial<Record<string, IconifyIconEntry>>
  aliases?: Partial<Record<string, { parent: string }>>
}

export interface IconSearchResult {
  /** The names found, as `prefix:name`. */
  icons: string[]
  total: number
  /** The sets they are from, by prefix. */
  collections: Record<string, { name: string; total: number; category?: string }>
}

/** An icon set: what a picker shows to choose one. */
export interface IconCollection {
  /** The set's part of an icon name, such as `lucide`. */
  prefix: string
  name: string
  total: number
  /** The license's title, such as `MIT`. */
  license: string | null
  category: string | null
  /** Drawn in the set's own colors, which an icon color does not change. */
  multicolor: boolean
}

/** An element an import turns into a layer: a group or the shape. */
export interface SVGElementLayer {
  kind: 'group' | 'shape'
  /** Shared by every path drawn inside the same element. */
  key: number
  /** The element's `id`, when it is drawn directly rather than through `<use>`. */
  name: string | null
  /** The clip region this element adds to `clipPaths`, by index. */
  clip: number | null
  opacity: number
  /** Which element of its code it is, for an SVG of a page kept as it was written. */
  element?: number
  tag: string
  /** The corner radius of a `<rect>` with the same one both ways, 0 for square corners. */
  radius?: number
}

/** Where a shape or text is in its SVG. */
interface SVGPlace {
  /** The `<g>` elements around it, outermost first, then the element itself. */
  elements: SVGElementLayer[]
  /** The transforms around it and its own, as the SVG writes them. */
  transform: string | null
  /** The clips around it, outermost first. */
  clipPaths?: SVGClipPathRegion[]
}

/** A shape as a path, before its transform. */
export interface IconPathInfo extends SVGPlace {
  d: string
  fill: string | null
  fillOpacity: number
  /** Which side of the path is inside, for its fill and where it clips. */
  fillRule: WindingRule
  stroke: (PathStroke & { opacity: number }) | null
}

export type SVGClipPathInfo = Pick<IconPathInfo, 'd' | 'fillRule' | 'transform'>

/** The region a `<clipPath>` lets through. */
export interface SVGClipPathRegion {
  /** The element's `id`. */
  id: string
  units: 'userSpaceOnUse' | 'objectBoundingBox'
  paths: SVGClipPathInfo[]
}

/** A `<text>` element. */
export interface SVGTextInfo extends SVGPlace {
  pieces: SVGTextPiece[]
  /** How many paths come before the text in drawing order. */
  pathIndex: number
}

/** Text that starts at one position: a `<text>`, or a `<tspan>` that moves to a new one. */
export interface SVGTextPiece {
  runs: SVGTextRun[]
  anchor: 'start' | 'middle' | 'end'
  /** The baseline origin, in the text element's own coordinates. */
  x: number
  y: number
  /** The `<tspan>` it starts with, as {@link SVGElementLayer.element} has it. */
  element?: number
}

/** A stretch of SVG text in one style, such as a `<tspan>` on the same line. */
export interface SVGTextRun {
  text: string
  /** The first family the SVG names that is not a generic one such as `sans-serif`. */
  fontFamily: string | null
  fontSize: number
  fontWeight: number
  italic: boolean
  letterSpacing: number
  textDecoration: 'NONE' | 'UNDERLINE' | 'STRIKETHROUGH'
  fill: string | null
  fillOpacity: number
}

/** The shapes and text an SVG draws, in drawing order. */
export interface SVGContent {
  paths: IconPathInfo[]
  texts: SVGTextInfo[]
}
