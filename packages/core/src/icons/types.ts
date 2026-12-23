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

/** A family of icons that people can browse. */
export interface IconCollection {
  /** Its short name, which starts the full name of its icons (`lucide`). */
  prefix: string
  name: string
  total: number
  /** How the license is called, as `MIT` is. */
  license: string | null
  category: string | null
  /** True when its icons cannot be recolored. */
  multicolor: boolean
}

/**
 * Where a path or a text was in the SVG: one step of the way down, a group or the element itself.
 */
export interface SVGElementLayer {
  kind: 'group' | 'shape'
  /** Tells elements apart; what comes from the same one has the same key. */
  key: number
  /** What the layer is called: the SVG's `id`. Null when it has none, or comes from a `<use>`. */
  name: string | null
  /** Index in `clipPaths` of what cuts it, if anything. */
  clip: number | null
  opacity: number
  /** Which element of its code it is, for an SVG of a page kept as it was written. */
  element?: number
  /** From its own coordinates to those of the drawing, as a `transform`. */
  transform: string | null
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
  /** Its rank among the paths, so that both stack as in the SVG. */
  pathIndex: number
}

/** A piece of text with a position of its own. A `<tspan>` with an `x` or a `y` starts another. */
export interface SVGTextPiece {
  runs: SVGTextRun[]
  anchor: 'start' | 'middle' | 'end'
  /** Where the writing line begins, before `matrix`. */
  x: number
  y: number
  /** The `<tspan>` it starts with, as {@link SVGElementLayer.element} has it. */
  element?: number
}

/** Characters that share one look within a piece. */
export interface SVGTextRun {
  text: string
  /** The font to try, ignoring generic names; null when there are only those. */
  fontFamily: string | null
  fontSize: number
  fontWeight: number
  italic: boolean
  letterSpacing: number
  textDecoration: 'NONE' | 'UNDERLINE' | 'STRIKETHROUGH'
  fill: string | null
  fillOpacity: number
}

/** What is left of an SVG once read. Both lists keep the order of the file. */
export interface SVGContent {
  paths: IconPathInfo[]
  texts: SVGTextInfo[]
}
