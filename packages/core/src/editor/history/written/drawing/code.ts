import type { HTMLElementNode, HTMLRoom, HTMLSource } from '@kalka/engine'
import { getAxisAlignedBoundsThrough } from '@kalka/scene-graph/coordinate'
import { Extent } from '@kalka/scene-graph/geometry'
import Matrix, { type Mat3 } from '@kalka/scene-graph/matrix'
import { parseSVGPath } from '@kalka/scene-graph/parse-path'
import type { Rect, Size, Vector } from '@kalka/scene-graph/primitives'

import { isShape, outlineOf } from '#core/icons/svg/outline'
import { renderSVGNode, svg } from '#core/io/formats/svg/node'
import { round } from '#core/io/formats/svg/paths'
import { computeAccurateBounds } from '#core/vector/segment'
import {
  fittedViewport,
  nestedViewport,
  svgMatrix,
  viewBoxOf
} from '#core/vector/vectorize/svg/transform'
import type { SVGViewport } from '#core/vector/vectorize/svg/viewport'

import { isPlacedBy, originIn, placedByStyle, PLACING, translationIn, type SaidPlace } from './css'

/** A place in an SVG whose own coordinates are its parent's. */
export const UNPLACED: SVGViewport = {
  shown: { x: 0, y: 0, width: 1, height: 1 },
  scale: { x: 1, y: 1 },
  margin: { x: 0, y: 0 }
}

/** The attributes that say what a shape other than a `<path>` is. */
const GEOMETRY: ReadonlySet<string> = new Set(
  'x y width height rx ry cx cy r x1 y1 x2 y2 points'.split(' ')
)

/** The id of what an element draws in its place, as a `<use>` does. */
const referenceOf = ({ attributes = {} }: HTMLElementNode): string | null => {
  const { 'xlink:href': old = '', href = old } = attributes
  return href.startsWith('#') ? href.slice(1) : null
}

const DECLARATION = /\s*([^:;]+?)\s*:\s*([^;]*)/g

/** The declarations of a `style` attribute, by property. */
function declarationsIn(style: string | undefined): Map<string, string> {
  return new Map(
    Array.from((style ?? '').matchAll(DECLARATION), ([, name, value]) => [name, value])
  )
}

/** What is asked of the style of a shape: where it is, and how it is painted. */
const STYLED = [
  ...PLACING,
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-opacity',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'stop-color',
  'stop-opacity',
  'opacity',
  'display',
  'font-size',
  'font-family',
  'font-weight',
  'font-style',
  'letter-spacing',
  'text-decoration',
  'text-anchor'
]

/** An SVG in the code of a page: its elements, and where each one's own coordinates land. */
export class DrawingCode {
  private readonly elements = new Map<number, HTMLElementNode>()
  /** From the coordinates the SVG is written in to those of its layer. */
  readonly viewport: Mat3
  /** The part of its own coordinates that the SVG shows. */
  private readonly space: Rect
  /** How many of the layer's pixels a length written in the SVG is, as strokes take it. */
  readonly scale: number
  /** What the `<use>`s around the layer being written draw, each with that `<use>`. */
  private copied: ReadonlyMap<number, number> = new Map()
  /** The elements the SVG holds itself, not those it draws out of others. */
  private readonly own: ReadonlySet<number>
  /**
   * What the page's rules and `style` attributes say of each element, once asked, by the element
   * all of them are in: the SVG, or the page for what it draws out of others. A whole page with
   * many rules takes long to tell.
   */
  private readonly styles = new Map<number, Map<number, Map<string, string>>>()

  constructor(
    private readonly source: HTMLSource,
    readonly svg: number,
    size: Size,
    private readonly room: HTMLRoom
  ) {
    for (const element of source.elements(svg)) this.elements.set(element.id, element)
    this.own = new Set(this.elements.keys())
    this.borrow()
    const { width, height } = size
    this.space = viewBoxOf((name) => this.attribute(svg, name)) ?? { x: 0, y: 0, width, height }
    const ratio = this.attribute(svg, 'preserveAspectRatio')
    const mapping = fittedViewport(ratio, this.space, size)
    this.viewport = svgMatrix(null, mapping)
    this.scale = Math.min(mapping.scale.x, mapping.scale.y)
  }

  /** Adds what the SVG draws out of others of the page, such as the icons of a sprite. */
  private borrow(): void {
    let page: HTMLElementNode[] | undefined
    const pending = [...this.elements.values()]
    for (let element = pending.pop(); element; element = pending.pop()) {
      const reference = referenceOf(element)
      if (reference === null || this.named(reference)) continue
      page ??= this.source.elements(this.page)
      const target = page.find(({ attributes }) => attributes?.id === reference)
      for (const other of target ? this.source.elements(target.id) : []) {
        this.elements.set(other.id, other)
        pending.push(other)
      }
    }
  }

  private named(name: string): HTMLElementNode | undefined {
    return [...this.elements.values()].find(({ attributes }) => attributes?.id === name)
  }

  /**
   * Has what is written next measured as these `<use>`s draw it, outermost first: what they draw
   * is in the code once, and in the drawing at another place and size for each.
   */
  drawnThrough(uses: readonly number[]): void {
    this.copied = new Map(
      uses.flatMap((use) => {
        const element = this.elements.get(use)
        const target = element && this.named(referenceOf(element) ?? '')
        return target ? [[target.id, use]] : []
      })
    )
  }

  tag(id: number): string | undefined {
    return this.elements.get(id)?.name
  }

  attribute(id: number, name: string): string | undefined {
    return this.elements.get(id)?.attributes?.[name.toLowerCase()] ?? this.exact(id, name)
  }

  private exact(id: number, name: string): string | undefined {
    return this.elements.get(id)?.attributes?.[name]
  }

  numbers(id: number, name: string): number[] {
    return (this.attribute(id, name)?.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(
      Number
    )
  }

  /** The elements in `id`, not those in them. */
  children(id: number): HTMLElementNode[] {
    return [...this.elements.values()].filter(({ parent, name }) => parent === id && name)
  }

  /** Whether an element, or for an inherited property one around it, says `name` itself. */
  says(id: number, name: string): boolean {
    return this.attribute(id, name) !== undefined || this.inline(id).has(name)
  }

  /** What an element takes for an inherited property, and which one says it, itself or around it. */
  said(id: number, name: string): { value: string; by: number } | null {
    for (let at: number | null | undefined = id; at !== null && at !== undefined;) {
      const value = this.styled(at)?.get(name) ?? this.attribute(at, name)
      if (value !== undefined) return { value, by: at }
      at = at === this.svg ? undefined : this.elements.get(at)?.parent
    }
    return null
  }

  inline(id: number): Map<string, string> {
    return declarationsIn(this.attribute(id, 'style'))
  }

  /** From the coordinates of what an element holds to those the element itself is placed in. */
  private inside(id: number): Mat3 {
    const own = this.ownMatrix(id)
    const use = this.copied.get(id)
    if (this.tag(id) !== 'svg' && (use === undefined || this.tag(id) !== 'symbol')) return own
    const { transform } = nestedViewport(
      (name) => this.attribute(id, name),
      this.sizeAround(use ?? id),
      use === undefined ? undefined : (name) => this.attribute(use, name)
    )
    return Matrix.multiply(own, svgMatrix(transform, UNPLACED))
  }

  /** The size of the box an element is in: that of the nearest `<svg>` around it. */
  private sizeAround(id: number): Size {
    let parent = this.elements.get(id)?.parent ?? this.svg
    while (parent !== this.svg && this.tag(parent) !== 'svg')
      parent = this.elements.get(parent)?.parent ?? this.svg
    if (parent === this.svg) return this.space
    return nestedViewport((name) => this.attribute(parent, name), this.sizeAround(parent)).size
  }

  /** What a style says of an element, by property. */
  styled(id: number): ReadonlyMap<string, string> | undefined {
    return this.stylesAround(id).get(id)
  }

  private stylesAround(id: number): Map<number, Map<string, string>> {
    const around = this.own.has(id) ? this.svg : this.page
    let styles = this.styles.get(around)
    if (!styles) {
      styles = this.source.atRest(around, STYLED, this.room)
      this.styles.set(around, styles)
    }
    return styles
  }

  /** The id of the whole page. */
  get page(): number {
    return this.source.outline()[0]?.id ?? this.svg
  }

  /** What places an element over its `transform` attribute; the origin counts for that one too. */
  saidPlace(id: number): SaidPlace {
    const styled = this.styled(id)
    return (name) =>
      styled?.get(name) ?? (name.startsWith('transform-') ? this.attribute(id, name) : undefined)
  }

  /** Whether a style moves, turns or resizes an element. */
  isPlacedByStyle(id: number): boolean {
    return isPlacedBy(this.saidPlace(id))
  }

  /** The point an element is turned about; null where it cannot be told. */
  origin(id: number): Vector | null {
    const say = this.saidPlace(id)
    const said = say('transform-origin')
    if (said === undefined && say('transform-box') === undefined) return { x: 0, y: 0 }
    const box = this.referenceBox(id)
    return box && originIn(said, box)
  }

  /** The box that shares in a style of an element are of: that of the SVG unless it says so. */
  private referenceBox(id: number): Rect | null {
    const said = this.saidPlace(id)('transform-box') ?? 'view-box'
    if (said === 'view-box') return { x: 0, y: 0, ...this.sizeAround(id) }
    return said === 'fill-box' || said === 'content-box' ? this.bounds(id) : null
  }

  private boxOfShares(id: number): Rect {
    return this.referenceBox(id) ?? { x: 0, y: 0, width: Number.NaN, height: Number.NaN }
  }

  /** How far the `translate` of a style moves an element. */
  translation(id: number): Vector {
    return translationIn(this.saidPlace(id)('translate'), this.boxOfShares(id))
  }

  /** The box around what an element draws, in its own coordinates; null for one with a text. */
  bounds(id: number): Rect | null {
    const tag = this.tag(id) ?? ''
    if (isShape(tag)) {
      const data = outlineOf(tag, { getAttribute: (name) => this.attribute(id, name) ?? null })
      return data === null ? null : computeAccurateBounds(parseSVGPath(data, 'NONZERO'))
    }
    if (tag !== 'g' && tag !== 'a') return null
    const extent = new Extent()
    for (const child of this.children(id)) {
      const box = this.bounds(child.id)
      if (!box) return null
      const { x, y, width, height } = getAxisAlignedBoundsThrough(
        Matrix.multiply(this.ownMatrix(child.id), Matrix.translated(box.x, box.y)),
        box
      )
      extent.addPoint(x, y)
      extent.addPoint(x + width, y + height)
    }
    return extent.isEmpty ? null : extent.toRect()
  }

  /** What places an element does in its parent's coordinates: its attribute, and its style. */
  ownMatrix(id: number): Mat3 {
    const transform = this.attribute(id, 'transform')
    const written = transform ? svgMatrix(transform, UNPLACED) : Matrix.identity()
    const say = this.saidPlace(id)
    const isTurnedAbout = transform !== undefined && say('transform-origin') !== undefined
    if (!isPlacedBy(say) && !isTurnedAbout) return written
    // One turned about a point that cannot be told still turns what is in it.
    const origin = this.origin(id) ?? { x: 0, y: 0 }
    return placedByStyle(say, written, origin, this.boxOfShares(id)) ?? written
  }

  /** From the coordinates in which an element is placed to those of the SVG's layer. */
  around(id: number): Mat3 {
    const use = this.copied.get(id)
    if (use !== undefined) {
      const [x = 0] = this.numbers(use, 'x')
      const [y = 0] = this.numbers(use, 'y')
      return Matrix.multiply(this.around(use), this.ownMatrix(use), Matrix.translated(x, y))
    }
    const parent = this.elements.get(id)?.parent ?? this.svg
    return id === this.svg || parent === this.svg || !this.elements.has(parent)
      ? this.viewport
      : Matrix.multiply(this.around(parent), this.inside(parent))
  }

  /** How many of the layer's pixels a length written in an element is, as its stroke takes it. */
  scaleIn(id: number): number {
    return Matrix.scaleOf(Matrix.multiply(this.around(id), this.ownMatrix(id))) || 1
  }

  /** How many decimals show in the drawing: more where it is written small and drawn large. */
  get decimals(): number {
    return Math.min(6, Math.max(2, Math.ceil(Math.log10(Math.max(this.scale, 1e-6))) + 2))
  }

  round(value: number): number {
    return round(value, this.decimals)
  }

  /** Writes an attribute, or takes it away for null; false when the page refuses. */
  write(id: number, name: string, value: string | number | null): void {
    const text = typeof value === 'number' ? String(this.round(value)) : value
    if (this.source.edit({ op: 'attribute', id, name, value: text })) return
    const element = this.elements.get(id)
    if (!element) return
    const attributes = { ...element.attributes }
    if (text === null) Reflect.deleteProperty(attributes, name)
    else attributes[name] = text
    this.elements.set(id, { ...element, attributes })
  }

  /** Makes a shape of another kind, such as a `<rect>`, a `<path>` that draws `data`. */
  becomePath(source: HTMLSource, id: number, data: string): void {
    const { attributes = {} } = this.elements.get(id) ?? {}
    const kept = Object.entries(attributes).filter(([name]) => !GEOMETRY.has(name))
    const html = renderSVGNode(svg('path', { d: data, ...Object.fromEntries(kept) }))
    source.edit({ op: 'replace', id, html })
  }

  /** Writes a property in the `style` of an element, over what the page's rules say. */
  style(id: number, name: string, value: string | null): void {
    const styles = this.stylesAround(id)
    if (this.source.edit({ op: 'style', id, name, value })) return
    if (value !== null) this.source.edit({ op: 'outrank', id, name, ...this.room })
    const element = this.source.element(id)
    if (element && this.elements.has(id)) this.elements.set(id, element)
    if (value === null) this.styles.clear()
    else styles.set(id, new Map([...(styles.get(id) ?? []), [name, value]]))
  }

  /** Writes a presentation attribute, or in the `style` where that is what counts. */
  present(id: number, name: string, value: string | null): void {
    // CSS asks for a unit where an attribute takes a plain number.
    const isLength = name === 'font-size' || name === 'letter-spacing'
    const css = value !== null && isLength ? `${value}px` : value
    if (this.styled(id)?.has(name)) this.style(id, name, css)
    else this.write(id, name, value)
  }
}
