import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import { colorToDisplayCSS, colorToHex8, type RenderColorSpace } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'

import { svg, type SVGNode } from './node'

/** A closed outline as SVG path data and the fill rule that fills it. */
export interface SVGPathOutline {
  d: string
  evenOdd: boolean
}

/**
 * The outline a boolean operation draws in its own coordinates, which only path operations can
 * compute; null when they are unavailable, so the layer's saved geometry draws instead.
 */
export type BooleanPathResolver = (graph: SceneGraph, node: SceneNode) => SVGPathOutline | null

/** Draws a layer into a drawing; null when the layer shows nothing. */
export type LayerDrawer = (node: SceneNode, drawing: SVGDrawing) => SVGNode | null

export interface SVGDrawingOptions {
  colorSpace: RenderColorSpace
  /**
   * Goes in front of every id. Two SVGs in one HTML page would otherwise mix up their gradients.
   */
  idPrefix?: string
  /** Which paints of a layer follow the CSS `color` of the page, as those of an icon can. */
  tint?: (node: SceneNode) => ReadonlyArray<'fill' | 'stroke'>
  booleanPath?: BooleanPathResolver
}

/**
 * One SVG being drawn from a document: what its layers share as they are drawn, which is the
 * `<defs>` they reference, the ids those take, and how colors are written.
 */
export class SVGDrawing {
  private readonly defs: SVGNode[] = []
  private readonly outlines = new Map<string, SVGPathOutline | null>()
  private readonly repeating = new Set<string>()
  private issued = 0

  constructor(
    readonly graph: SceneGraph,
    private readonly drawer: LayerDrawer,
    private readonly options: SVGDrawingOptions
  ) {}

  /** An id no other def of this drawing has, starting with the `kind` of def it is for. */
  nextId(kind: string): string {
    return `${this.options.idPrefix ?? ''}${kind}${this.issued++}`
  }

  /** Adds a def that carries its own `id`, and returns the `url()` that references it. */
  define(def: SVGNode): string {
    this.defs.push(def)
    return `url(#${def.attrs.id})`
  }

  /** The `<defs>` element, once everything is drawn; null when nothing needed one. */
  defsElement(): SVGNode | null {
    return this.defs.length === 0 ? null : svg('defs', {}, ...this.defs)
  }

  /** A color in the drawing's color space, any transparency included in it. */
  color(color: Color, opacity = 1): string {
    const { colorSpace } = this.options
    const painted = { ...color, a: color.a * opacity }
    return colorSpace === 'display-p3'
      ? colorToDisplayCSS(painted, { colorSpace })
      : colorToHex8(painted)
  }

  isTinted(node: SceneNode, paint: 'fill' | 'stroke'): boolean {
    return this.options.tint?.(node).includes(paint) ?? false
  }

  draw(node: SceneNode): SVGNode | null {
    return this.drawer(node, this)
  }

  /**
   * Draws a layer at its own origin, as if nothing placed, turned, mirrored, or faded it. Null
   * for a layer already being drawn this way, since a pattern can repeat a layer it fills.
   */
  drawRepeated(source: SceneNode): SVGNode | null {
    if (this.repeating.has(source.id)) return null
    this.repeating.add(source.id)
    try {
      // A pattern shows its source whether or not the source itself is hidden.
      return this.draw({ ...atOrigin(source), visible: true })
    } finally {
      this.repeating.delete(source.id)
    }
  }

  /** What a boolean operation's operands combine into, worked out once per layer. */
  booleanOutline(node: SceneNode): SVGPathOutline | null {
    const { booleanPath } = this.options
    if (!booleanPath) return null
    const known = this.outlines.get(node.id)
    if (known !== undefined) return known
    const outline = booleanPath(this.graph, node)
    this.outlines.set(node.id, outline)
    return outline
  }
}

/** A layer without its position, rotation, flips, and opacity. */
export function atOrigin(node: SceneNode): SceneNode {
  return { ...node, x: 0, y: 0, rotation: 0, flipX: false, flipY: false, opacity: 1 }
}
