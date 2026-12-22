import type { HTMLElementNode, HTMLSource } from '@kalka/engine'
import Matrix, { type Mat3 } from '@kalka/scene-graph/matrix'
import type { Rect, Size } from '@kalka/scene-graph/primitives'

import { renderSVGNode, svg } from '#core/io/formats/svg/node'
import { round } from '#core/io/formats/svg/paths'
import {
  nestedViewport,
  resolveSVGViewportMapping,
  svgMatrix,
  viewBoxOf,
  type SVGViewportMapping
} from '#core/vector/vectorize/svg/transform'

/** A place in an SVG whose own coordinates are its parent's. */
const UNPLACED: SVGViewportMapping = {
  space: { x: 0, y: 0, width: 1, height: 1 },
  scaleX: 1,
  scaleY: 1,
  offsetX: 0,
  offsetY: 0
}

/** The attributes that say what a shape other than a `<path>` is. */
const GEOMETRY: ReadonlySet<string> = new Set(
  'x y width height rx ry cx cy r x1 y1 x2 y2 points'.split(' ')
)

/** The id of what an element draws in its place, as a `<use>` does. */
const referenceOf = ({ attributes = {} }: HTMLElementNode): string | null => {
  const href = attributes.href ?? attributes['xlink:href']
  return href?.startsWith('#') ? href.slice(1) : null
}

const DECLARATION = /\s*([^:;]+?)\s*:\s*([^;]*)/g

/** The declarations of a `style` attribute, by property. */
function declarationsIn(style: string | undefined): Map<string, string> {
  return new Map(
    Array.from((style ?? '').matchAll(DECLARATION), ([, name, value]) => [name, value])
  )
}

/**
 * Whether a selector can be about an element. Only the last part of it is looked at, so one that
 * asks for more around the element counts too.
 */
function mayMatch(selector: string, { name, attributes = {} }: HTMLElementNode): boolean {
  const last =
    selector
      .trim()
      .split(/[\s>+~]+/)
      .at(-1) ?? ''
  const tag = /^[\w-]+/.exec(last)?.[0]
  if (tag && tag.toLowerCase() !== name?.toLowerCase()) return false
  const classes = new Set((attributes.class ?? '').split(/\s+/))
  const simple = last.replaceAll(/\([^)]*\)?|\[[^\]]*\]?/g, '')
  return Array.from(simple.matchAll(/([.#])([\w-]+)/g)).every(([, kind, word]) =>
    kind === '.' ? classes.has(word) : attributes.id === word
  )
}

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

  constructor(
    private readonly source: HTMLSource,
    readonly svg: number,
    size: Size
  ) {
    for (const element of source.elements(svg)) this.elements.set(element.id, element)
    this.borrow()
    const { width, height } = size
    this.space = viewBoxOf((name) => this.attribute(svg, name)) ?? { x: 0, y: 0, width, height }
    const ratio = this.attribute(svg, 'preserveAspectRatio')
    const mapping = resolveSVGViewportMapping(ratio, this.space, size)
    this.viewport = svgMatrix(null, mapping)
    this.scale = Math.min(mapping.scaleX, mapping.scaleY)
  }

  /** Adds what the SVG draws out of others of the page, such as the icons of a sprite. */
  private borrow(): void {
    let page: HTMLElementNode[] | undefined
    const pending = [...this.elements.values()]
    for (let element = pending.pop(); element; element = pending.pop()) {
      const reference = referenceOf(element)
      if (reference === null || this.named(reference)) continue
      page ??= this.source.elements(this.source.outline()[0]?.id ?? this.svg)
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

  /** What the `transform` attribute of an element does in its parent's coordinates. */
  ownMatrix(id: number): Mat3 {
    const transform = this.attribute(id, 'transform')
    return transform ? svgMatrix(transform, UNPLACED) : Matrix.identity()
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

  /** Writes a property in the `style` of an element. */
  style(id: number, name: string, value: string | null): void {
    this.source.edit({ op: 'style', id, name, value })
  }

  /** Whether a style sheet of the page says `name` of an element, and so wins over an attribute. */
  private isStyled(id: number, name: string): boolean {
    const element = this.elements.get(id)
    if (!element) return false
    return this.source
      .rules()
      .some(
        ({ selector, declarations }) =>
          declarations.some((declaration) => declaration.name === name) &&
          selector.split(',').some((part) => mayMatch(part, element))
      )
  }

  /** Writes a presentation attribute, or in the `style` where that is what counts. */
  present(id: number, name: string, value: string | null): void {
    // CSS asks for a unit where an attribute takes a plain number.
    const isLength = name === 'font-size' || name === 'letter-spacing'
    const css = value !== null && isLength ? `${value}px` : value
    if (this.inline(id).has(name) || this.isStyled(id, name)) this.style(id, name, css)
    else this.write(id, name, value)
  }
}
