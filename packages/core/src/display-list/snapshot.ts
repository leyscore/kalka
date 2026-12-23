import { OWN_BACKGROUND_ATTR } from '@kalka/scene-graph'

import {
  STYLE_INDEX,
  type CapturedDocument,
  type CapturedSnapshot,
  type StyleName
} from './capture'
import {
  boxShadows,
  cornerRadii,
  displayColor,
  gradientOf,
  outsetRadii,
  outsetRect,
  pixels,
  splitTopLevel
} from './css'
import {
  DISPLAY_LIST_VERSION,
  type DisplayFont,
  type DisplayImageFit,
  type DisplayList,
  type DisplayOp,
  type DisplayRadii,
  type DisplayRect
} from './types'

export interface DisplayListOptions {
  /** The page's size in CSS pixels; the root box's when absent. */
  width?: number
  height?: number
}

const ELEMENT = 1
const TEXT = 3

/** Elements whose pixels come from something other than the boxes and text a list describes. */
const DRAWN_ELSEWHERE = new Set([
  'SVG',
  'CANVAS',
  'VIDEO',
  'IFRAME',
  'OBJECT',
  'EMBED',
  'INPUT',
  'TEXTAREA',
  'SELECT',
  'PROGRESS',
  'METER'
])

/**
 * The page's own boxes. What they draw is the page's and not the artboard's, unless the page is
 * the artboard's own code, marked with {@link OWN_BACKGROUND_ATTR}.
 */
const PAGE_BOXES = new Set(['#document', 'HTML', 'BODY'])

const FITS = new Set<string>(['fill', 'contain', 'cover', 'none', 'scale-down'])

/** A scope what follows is drawn in: clipped to a box, or drawn as one faded group. */
interface Scope {
  key: string
  op: DisplayOp
}

/** One thing to draw, in paint order, within the scopes of its ancestors. */
interface Item {
  box: number
  phase: 'box' | 'outline' | 'text'
}

class Converter {
  private readonly strings: string[]
  private readonly layout: CapturedDocument['layout']
  private readonly nodes: CapturedDocument['nodes']
  /** The layout index of each box's nearest ancestor with a box; -1 for the root. */
  private readonly parents: number[]
  private readonly textBoxes = new Map<number, number[]>()
  private readonly ops: DisplayOp[] = []
  private readonly fonts: DisplayFont[] = []
  private readonly fontKeys = new Map<string, number>()
  private readonly images: string[] = []
  private readonly unsupported = new Set<string>()
  private readonly scopes = new Map<number, Scope[]>()
  /** Whether the page is an artboard's own code, its `html` and `body` part of the design. */
  private readonly ownPage: boolean
  /** The box whose background covers the page instead of the box. */
  private pageBackground: number | null = null

  constructor(
    snapshot: CapturedSnapshot,
    private readonly page: CapturedDocument
  ) {
    this.strings = snapshot.strings
    this.layout = page.layout
    this.nodes = page.nodes
    this.ownPage = this.layout.nodeIndex.some(
      (node, box) =>
        this.nodeName(box) === 'HTML' && this.attribute(node, OWN_BACKGROUND_ATTR) !== undefined
    )
    const boxOfNode = new Map<number, number>()
    for (const [box, node] of this.layout.nodeIndex.entries()) boxOfNode.set(node, box)
    const parentIndex = this.nodes.parentIndex ?? []
    const parentBox = (node: number): number => {
      let up = parentIndex.at(node) ?? -1
      while (up >= 0 && !boxOfNode.has(up)) up = parentIndex.at(up) ?? -1
      return boxOfNode.get(up) ?? -1
    }
    this.parents = this.layout.nodeIndex.map(parentBox)
    for (const [index, box] of page.textBoxes.layoutIndex.entries()) {
      const boxes = this.textBoxes.get(box)
      if (boxes) boxes.push(index)
      else this.textBoxes.set(box, [index])
    }
  }

  convert(options: DisplayListOptions): DisplayList {
    const root = this.layout.bounds.at(0)
    const width = options.width ?? root?.[2] ?? 0
    const height = options.height ?? root?.[3] ?? 0
    this.paintPage([0, 0, width, height])
    const items = this.itemsInPaintOrder()
    const open: Scope[] = []
    for (const item of items) {
      const scopes = this.scopesOf(item)
      let shared = 0
      while (
        shared < open.length &&
        shared < scopes.length &&
        open[shared].key === scopes[shared].key
      ) {
        shared++
      }
      while (open.length > shared) {
        open.pop()
        this.ops.push({ op: 'restore' })
      }
      for (const scope of scopes.slice(shared)) {
        open.push(scope)
        this.ops.push(scope.op)
      }
      if (item.phase === 'box') this.paintBox(item.box)
      else if (item.phase === 'outline') this.paintOutline(item.box)
      else this.paintText(item.box)
    }
    for (const _ of open) this.ops.push({ op: 'restore' })
    return {
      version: DISPLAY_LIST_VERSION,
      width,
      height,
      ops: this.ops,
      fonts: this.fonts,
      images: this.images,
      unsupported: [...this.unsupported].sort()
    }
  }

  private style(box: number, name: StyleName): string {
    const column = STYLE_INDEX.get(name)
    const styles = this.layout.styles.at(box)
    const index = column === undefined || !styles ? undefined : styles.at(column)
    return index === undefined || index < 0 ? '' : (this.strings.at(index) ?? '')
  }

  private nodeType(box: number): number {
    return this.nodes.nodeType?.[this.layout.nodeIndex[box]] ?? 0
  }

  private nodeName(box: number): string {
    const name = this.nodes.nodeName?.[this.layout.nodeIndex[box]] ?? -1
    return (this.strings[name] ?? '').toUpperCase()
  }

  private rect(box: number): DisplayRect {
    const [x = 0, y = 0, width = 0, height = 0] = this.layout.bounds[box] ?? []
    return [x, y, width, height]
  }

  private isText(box: number): boolean {
    return this.nodeType(box) === TEXT
  }

  /**
   * Boxes in the order the browser paints them. Those of one paint layer share its paint order
   * and draw in tree order; a layer's own outline draws once the rest of the layer has.
   */
  private itemsInPaintOrder(): Item[] {
    const orders = this.layout.paintOrders
    const boxes = this.layout.nodeIndex.map((_, box) => box)
    if (orders) boxes.sort((a, b) => orders[a] - orders[b] || a - b)
    const items: Item[] = []
    let layerRoot = -1
    let layerOrder = Number.NaN
    for (const box of boxes) {
      const order = orders?.[box] ?? box
      if (order !== layerOrder) {
        if (layerRoot >= 0) items.push({ box: layerRoot, phase: 'outline' })
        layerOrder = order
        layerRoot = this.isText(box) ? -1 : box
      }
      if (this.isText(box)) {
        items.push({ box, phase: 'text' })
        continue
      }
      if (this.nodeType(box) !== ELEMENT && !PAGE_BOXES.has(this.nodeName(box))) continue
      items.push({ box, phase: 'box' })
      if (box !== layerRoot) items.push({ box, phase: 'outline' })
    }
    if (layerRoot >= 0) items.push({ box: layerRoot, phase: 'outline' })
    return items
  }

  /** The element a box's styles are its own for: a text's are its parent's. */
  private owner(box: number): number {
    return this.isText(box) ? this.parents[box] : box
  }

  private scopesOf(item: Item): Scope[] {
    const element = this.owner(item.box)
    if (element < 0) return []
    // An outline is not clipped by its own box, and draws in the same scopes as the box.
    const key = item.phase === 'text' ? -element - 1 : element
    let scopes = this.scopes.get(key)
    if (!scopes) {
      scopes = this.buildScopes(element, item.phase === 'text')
      this.scopes.set(key, scopes)
    }
    return scopes
  }

  /**
   * The scopes an element draws in, the outermost first: the groups of its faded ancestors and
   * its own, and the clips of the ancestors that clip it. An absolutely placed element is
   * clipped only from its containing block up, a fixed one by nothing.
   */
  private buildScopes(element: number, inside: boolean): Scope[] {
    const scopes: Scope[] = []
    let position = inside ? 'static' : this.style(element, 'position')
    const opacity = Number(this.style(element, 'opacity') || 1)
    if (inside) {
      const clip = this.clipOf(element)
      if (clip) scopes.push(clip)
    }
    if (opacity < 1) scopes.push({ key: `g${element}`, op: { op: 'group', opacity } })
    for (let up = this.parents[element]; up >= 0; up = this.parents[up]) {
      const upPosition = this.style(up, 'position')
      const contains = position !== 'fixed' && (position !== 'absolute' || upPosition !== 'static')
      if (contains) {
        const clip = this.clipOf(up)
        if (clip) scopes.push(clip)
        position = upPosition
      }
      const upOpacity = Number(this.style(up, 'opacity') || 1)
      if (upOpacity < 1) scopes.push({ key: `g${up}`, op: { op: 'group', opacity: upOpacity } })
    }
    return scopes.reverse()
  }

  /** The clip an element puts on what it holds: its padding box, when it does not overflow. */
  private clipOf(box: number): Scope | null {
    // The window clips for them.
    if (PAGE_BOXES.has(this.nodeName(box))) return null
    const x = this.style(box, 'overflow-x')
    const y = this.style(box, 'overflow-y')
    if ((x === 'visible' || x === '') && (y === 'visible' || y === '')) return null
    const rect = this.rect(box)
    const [top, right, bottom, left] = this.borderWidths(box)
    const radii = this.radii(box, rect)
    return {
      key: `c${box}`,
      op: {
        op: 'clip',
        rect: outsetRect(rect, -top, -right, -bottom, -left),
        radii: outsetRadii(radii, -top, -right, -bottom, -left)
      }
    }
  }

  private borderWidths(box: number): [number, number, number, number] {
    const side = (name: 'top' | 'right' | 'bottom' | 'left') =>
      this.style(box, `border-${name}-style`) === 'none'
        ? 0
        : (pixels(this.style(box, `border-${name}-width`)) ?? 0)
    return [side('top'), side('right'), side('bottom'), side('left')]
  }

  private radii(box: number, [, , width, height]: DisplayRect): DisplayRadii | undefined {
    const radii = cornerRadii(
      [
        this.style(box, 'border-top-left-radius'),
        this.style(box, 'border-top-right-radius'),
        this.style(box, 'border-bottom-right-radius'),
        this.style(box, 'border-bottom-left-radius')
      ],
      width,
      height
    )
    if (radii === null) this.unsupported.add('border-radius')
    return radii ?? undefined
  }

  /** Notes what an element draws that a list does not describe. */
  private check(box: number): void {
    const differs = (name: StyleName, ...plain: string[]) => {
      const value = this.style(box, name)
      if (value !== '' && !plain.includes(value)) this.unsupported.add(name)
    }
    differs('filter', 'none')
    differs('backdrop-filter', 'none')
    differs('mix-blend-mode', 'normal')
    differs('mask-image', 'none')
    differs('clip-path', 'none')
    differs('border-shape', 'none')
    differs('writing-mode', 'horizontal-tb')
    differs('direction', 'ltr')
    differs('background-clip', 'border-box')
    const transform = this.style(box, 'transform')
    // A move keeps boxes upright, which their bounds already tell; a turn or a scale does not.
    if (transform && transform !== 'none') {
      const matrix = /^matrix\(1, 0, 0, 1, [^,]+, [^,]+\)$/.test(transform)
      if (!matrix) this.unsupported.add('transform')
    }
    const name = this.nodeName(box)
    if (DRAWN_ELSEWHERE.has(name)) this.unsupported.add(name.toLowerCase())
  }

  /** Whether a box is the page's own and draws nothing of the design. */
  private isBare(box: number): boolean {
    return !this.ownPage && PAGE_BOXES.has(this.nodeName(box))
  }

  /**
   * The background of a page drawn from its code, over all of it: as in CSS, that of its `html`,
   * or else of its `body`, which then has none of its own.
   */
  private paintPage(page: DisplayRect): void {
    if (!this.ownPage) return
    const boxes = this.layout.nodeIndex.map((_, box) => box)
    const html = boxes.find((box) => this.nodeName(box) === 'HTML')
    if (html === undefined) return
    const painted = [html, boxes.find((box) => this.nodeName(box) === 'BODY')].find(
      (box) => box !== undefined && this.hasBackground(box)
    )
    if (painted === undefined) return
    this.pageBackground = painted
    const image = this.style(painted, 'background-image')
    // An image is placed in the box of the `html` and repeats past it.
    const fills = this.rect(html).every((edge, index) => Math.abs(edge - page[index]) < 0.5)
    if (image !== '' && image !== 'none' && !fills) this.unsupported.add('background-size')
    // Faded or turned with the page, it is no longer a plain fill behind it.
    if (Number(this.style(html, 'opacity') || 1) < 1) this.unsupported.add('opacity')
    this.paintBackground(painted, page, undefined, page)
  }

  private hasBackground(box: number): boolean {
    const image = this.style(box, 'background-image')
    return (
      displayColor(this.style(box, 'background-color')) !== null ||
      (image !== '' && image !== 'none')
    )
  }

  private paintBox(box: number): void {
    if (this.style(box, 'display') === 'none') return
    this.check(box)
    if (this.style(box, 'visibility') !== 'visible' || this.isBare(box)) return
    const rect = this.rect(box)
    if (rect[2] <= 0 || rect[3] <= 0) return
    const radii = this.radii(box, rect)
    const shadows = boxShadows(this.style(box, 'box-shadow'))
    if (!shadows) this.unsupported.add('box-shadow')
    // The first shadow listed lies on top, so the last draws first.
    for (const shadow of [...(shadows ?? [])].reverse()) {
      if (!shadow.inset) this.ops.push({ op: 'shadow', rect, radii, ...shadow })
    }
    const widths = this.borderWidths(box)
    const padding = outsetRect(rect, -widths[0], -widths[1], -widths[2], -widths[3])
    if (box !== this.pageBackground) this.paintBackground(box, rect, radii, padding)
    const paddingRadii = outsetRadii(radii, -widths[0], -widths[1], -widths[2], -widths[3])
    for (const shadow of [...(shadows ?? [])].reverse()) {
      if (shadow.inset)
        this.ops.push({ op: 'shadow', rect: padding, radii: paddingRadii, ...shadow })
    }
    if (this.nodeName(box) === 'IMG') this.paintImage(box, padding, paddingRadii)
    this.paintBorder(box, rect, radii, widths, padding, paddingRadii)
  }

  /** Paints a box's background over `rect`, its images placed in `area`, the padding box. */
  private paintBackground(
    box: number,
    rect: DisplayRect,
    radii: DisplayRadii | undefined,
    area: DisplayRect
  ): void {
    const color = displayColor(this.style(box, 'background-color'))
    if (color) this.ops.push({ op: 'fill', rect, radii, paint: color })
    const image = this.style(box, 'background-image')
    if (!image || image === 'none') return
    const layers = splitTopLevel(image, ',')
    const plain = (name: StyleName, value: string) =>
      splitTopLevel(this.style(box, name), ',').every((layer) => layer === value)
    // A gradient the size of its box, as it is by default, neither repeats nor moves.
    if (!plain('background-size', 'auto') || !plain('background-position', '0% 0%')) {
      this.unsupported.add('background-size')
      return
    }
    // The first layer listed lies on top.
    for (const layer of layers.reverse()) {
      const gradient = gradientOf(layer, area)
      if (gradient) this.ops.push({ op: 'fill', rect, radii, paint: gradient })
      else this.unsupported.add('background-image')
    }
  }

  private paintImage(box: number, padding: DisplayRect, radii: DisplayRadii | undefined): void {
    const source = this.imageSource(box)
    const fit = this.style(box, 'object-fit') || 'fill'
    const position = this.style(box, 'object-position')
    if (!source || !FITS.has(fit) || (position !== '' && position !== '50% 50%')) {
      this.unsupported.add('img')
      return
    }
    const inset = (name: 'top' | 'right' | 'bottom' | 'left') =>
      pixels(this.style(box, `padding-${name}`)) ?? 0
    const rect = outsetRect(
      padding,
      -inset('top'),
      -inset('right'),
      -inset('bottom'),
      -inset('left')
    )
    if (rect[2] <= 0 || rect[3] <= 0) return
    let image = this.images.indexOf(source)
    if (image < 0) image = this.images.push(source) - 1
    this.ops.push({ op: 'image', rect, radii, image, fit: fit as DisplayImageFit })
  }

  /** The address an image element shows: the one the browser chose, else its `src`. */
  private imageSource(box: number): string | null {
    const node = this.layout.nodeIndex[box]
    const chosen = this.nodes.currentSourceURL
    const at = chosen?.index.indexOf(node) ?? -1
    if (chosen && at >= 0) return this.strings[chosen.value[at]] || null
    return this.attribute(node, 'src') || null
  }

  private attribute(node: number, name: string): string | undefined {
    const attributes = this.nodes.attributes?.[node] ?? []
    for (let index = 0; index + 1 < attributes.length; index += 2) {
      // An empty value has no string of its own.
      if (this.strings[attributes[index]] === name) return this.strings[attributes[index + 1]] ?? ''
    }
    return undefined
  }

  private paintBorder(
    box: number,
    rect: DisplayRect,
    radii: DisplayRadii | undefined,
    widths: readonly number[],
    padding: DisplayRect,
    paddingRadii: DisplayRadii | undefined
  ): void {
    const sides = (['top', 'right', 'bottom', 'left'] as const).filter(
      (_, index) => widths[index] > 0
    )
    if (sides.length === 0) return
    const colors = new Set(sides.map((side) => this.style(box, `border-${side}-color`)))
    const solid = sides.every((side) => this.style(box, `border-${side}-style`) === 'solid')
    // Sides of one color in one piece; dashes and corners where two colors meet are not drawn.
    if (colors.size > 1 || !solid) {
      this.unsupported.add('border')
      return
    }
    const color = displayColor([...colors][0])
    if (!color) return
    this.ops.push({
      op: 'ring',
      outer: rect,
      outerRadii: radii,
      inner: padding,
      innerRadii: paddingRadii,
      color
    })
  }

  private paintOutline(box: number): void {
    if (this.style(box, 'visibility') !== 'visible' || this.isBare(box)) return
    const style = this.style(box, 'outline-style')
    const width = pixels(this.style(box, 'outline-width')) ?? 0
    if (style === '' || style === 'none' || width <= 0) return
    const color = displayColor(this.style(box, 'outline-color'))
    if (style !== 'solid') {
      this.unsupported.add('outline-style')
      return
    }
    const rect = this.rect(box)
    if (!color || rect[2] <= 0 || rect[3] <= 0) return
    const radii = this.radii(box, rect)
    const offset = pixels(this.style(box, 'outline-offset')) ?? 0
    this.ops.push({
      op: 'ring',
      outer: outsetRect(rect, offset + width),
      outerRadii: outsetRadii(radii, offset + width),
      inner: outsetRect(rect, offset),
      innerRadii: outsetRadii(radii, offset),
      color
    })
  }

  private font(box: number): number {
    const families = splitTopLevel(this.style(box, 'font-family'), ',').map((family) =>
      family.replace(/^["']|["']$/g, '')
    )
    const weight = Number(this.style(box, 'font-weight')) || 400
    const italic = this.style(box, 'font-style') !== 'normal'
    const key = `${families.join(',')}|${weight}|${italic}`
    let index = this.fontKeys.get(key)
    if (index === undefined) {
      index = this.fonts.push({ families, weight, italic }) - 1
      this.fontKeys.set(key, index)
    }
    return index
  }

  private paintText(box: number): void {
    const boxes = this.textBoxes.get(box)
    if (!boxes || this.style(box, 'visibility') !== 'visible') return
    const differs = (name: StyleName, ...plain: string[]) => {
      const value = this.style(box, name)
      if (value !== '' && !plain.includes(value)) this.unsupported.add(name)
    }
    differs('text-shadow', 'none')
    differs('-webkit-text-stroke-width', '0px')
    differs('text-overflow', 'clip')
    differs('font-variation-settings', 'normal')
    differs('font-feature-settings', 'normal')
    const text = this.strings[this.layout.text[box]] ?? ''
    const size = pixels(this.style(box, 'font-size'))
    const color =
      displayColor(this.style(box, '-webkit-text-fill-color')) ??
      displayColor(this.style(box, 'color'))
    if (size === null || size <= 0 || !color) return
    const font = this.font(box)
    const letterSpacing = pixels(this.style(box, 'letter-spacing')) ?? undefined
    const lines = this.style(box, 'text-decoration-line')
    for (const index of boxes) {
      const [x = 0, y = 0, width = 0, height = 0] = this.page.textBoxes.bounds[index] ?? []
      const start = this.page.textBoxes.start[index]
      const run = text.slice(start, start + this.page.textBoxes.length[index])
      if (run.trim() === '') continue
      const line: Extract<DisplayOp, { op: 'text' }> = {
        op: 'text',
        x,
        top: y,
        width,
        height,
        text: run,
        font,
        size,
        color
      }
      if (letterSpacing) line.letterSpacing = letterSpacing
      if (lines.includes('underline')) line.underline = true
      if (lines.includes('line-through')) line.strike = true
      this.ops.push(line)
    }
  }
}

/**
 * What the browser painted for a page, from a snapshot of its boxes taken with
 * {@link DISPLAY_LIST_STYLES} and paint orders. The page's own background is left out, so the
 * list draws on whatever lies below it.
 */
export function displayListFromSnapshot(
  snapshot: CapturedSnapshot,
  options: DisplayListOptions = {}
): DisplayList {
  const page = snapshot.documents.at(0)
  if (!page) {
    return {
      version: DISPLAY_LIST_VERSION,
      width: options.width ?? 0,
      height: options.height ?? 0,
      ops: [],
      fonts: [],
      images: [],
      unsupported: ['document']
    }
  }
  return new Converter(snapshot, page).convert(options)
}
