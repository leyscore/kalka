import { contentText, countDocument, countsWithCounters } from './counters'
// Turns an element of the page into standalone HTML: a copy of its subtree where each element
// carries the styles the browser computed for it, URLs made absolute, pseudo-elements turned
// into real elements and the fonts it uses declared. Kalka pastes that HTML as editable layers;
// any other editor reads it as plain HTML and CSS.
import {
  backInPlace,
  finalDeclarations,
  parseDeclarations,
  shifted,
  statesOrigin,
  UNSCROLLED,
  unscrolled,
  writeDeclarations
} from './declarations'
import { drawnChildren } from './drawn-children'
import { fontStackRewriter } from './drawn-font'
import { hiddenFaces } from './hidden-sheets'
import { rootDeclarations } from './root'
import type { Shots } from './shots'

/** How the styles are written: inline on each element (Kalka) or as classes in a stylesheet. */
export type CaptureFormat = 'kalka' | 'html'

export interface Capture {
  html: string
  /** Elements in the copy, the layers Kalka will build. */
  layers: number
  images: number
  fonts: string[]
  /** Parts that could not come along as they are, such as a frame from another site. */
  replaced: number
}

/** The properties that decide how an element looks and lays out. */
export const PROPERTIES = [
  'display',
  'position',
  'top',
  'right',
  'bottom',
  'left',
  'z-index',
  'float',
  'clear',
  'box-sizing',
  'width',
  'height',
  'min-width',
  'min-height',
  'max-width',
  'max-height',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'flex-direction',
  'flex-wrap',
  'justify-content',
  'align-items',
  'justify-items',
  'align-content',
  'align-self',
  'justify-self',
  'flex-grow',
  'flex-shrink',
  'flex-basis',
  'order',
  'gap',
  'row-gap',
  'column-gap',
  'grid-template-columns',
  'grid-template-rows',
  // The names `grid-column: hero` places by, and the direction the unplaced ones fill in.
  'grid-template-areas',
  'grid-auto-flow',
  'grid-auto-columns',
  'grid-auto-rows',
  'grid-column',
  'grid-row',
  'column-count',
  'column-width',
  'column-rule',
  'column-span',
  'overflow',
  // How much room a scrollbar takes, and whether it shows.
  'scrollbar-width',
  'scrollbar-color',
  'color',
  'background-color',
  'background-image',
  'background-size',
  'background-position',
  'background-repeat',
  'background-origin',
  // With a clear text fill, what paints a gradient in the letters rather than behind them.
  'background-clip',
  '-webkit-text-fill-color',
  'background-blend-mode',
  'border-top',
  'border-right',
  'border-bottom',
  'border-left',
  'border-radius',
  'border-collapse',
  'border-spacing',
  'table-layout',
  'outline',
  'outline-offset',
  'box-shadow',
  'opacity',
  'visibility',
  'transform',
  'translate',
  'rotate',
  'scale',
  'transform-origin',
  'filter',
  'backdrop-filter',
  'mix-blend-mode',
  'isolation',
  'clip-path',
  'mask-image',
  'mask-size',
  'mask-position',
  'mask-repeat',
  'object-fit',
  'object-position',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'font-stretch',
  'font-feature-settings',
  'font-variation-settings',
  'font-variant-numeric',
  'font-variant-ligatures',
  'font-kerning',
  'line-height',
  'letter-spacing',
  'text-align',
  'text-transform',
  'text-decoration',
  'text-shadow',
  'white-space',
  'text-wrap-mode',
  'text-wrap-style',
  'word-break',
  'overflow-wrap',
  'hyphens',
  'text-indent',
  'word-spacing',
  'text-overflow',
  '-webkit-line-clamp',
  'writing-mode',
  'direction',
  'list-style-type',
  'vertical-align',
  'aspect-ratio'
] as const

/** Inherited properties: written only where they change from the parent. */
export const INHERITED = new Set<string>([
  'color',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'font-stretch',
  'font-feature-settings',
  'font-variation-settings',
  'font-variant-numeric',
  'font-variant-ligatures',
  'font-kerning',
  'line-height',
  'letter-spacing',
  'text-align',
  'text-transform',
  'white-space',
  'text-wrap-mode',
  'text-wrap-style',
  'word-break',
  'overflow-wrap',
  'hyphens',
  'text-indent',
  'word-spacing',
  'list-style-type',
  'visibility',
  'border-collapse',
  'border-spacing',
  'text-shadow',
  'writing-mode',
  'direction',
  'scrollbar-color'
])

/** Lines around or between boxes: one drawn by neither the page nor the browser is left out. */
const LINES = /^(?:border-(?:top|right|bottom|left)|outline|column-rule)$/
const DRAWN_LINE = /(?:^| )(?:solid|dashed|dotted|double|groove|ridge|inset|outset|auto)(?: |$)/
const NO_WIDTH = /(?:^| )0px(?: |$)/

function drawsLine(value: string): boolean {
  return DRAWN_LINE.test(value) && !NO_WIDTH.test(value)
}

// A `<source>` only offers its parent files to choose from: the copy keeps the one chosen.
export const DROPPED_TAGS = new Set([
  'SCRIPT',
  'NOSCRIPT',
  'STYLE',
  'LINK',
  'META',
  'TEMPLATE',
  'SOURCE',
  'TRACK'
])

/** Elements whose size is their own, not their content's: they keep a width and height. */
const SIZED = new Set([
  'IMG',
  'SVG',
  'VIDEO',
  'CANVAS',
  'INPUT',
  'TEXTAREA',
  'SELECT',
  'IFRAME',
  'HR',
  'BUTTON'
])

/**
 * The browser's own style for each tag, read in an empty document: what a pasted element gets
 * without the page's stylesheets, so what the copy must write when the page says otherwise.
 */
/** Inherited text styles no browser gives by default, for `BrowserDefaults.underMarkedParent`. */
const MARKED_PARENT =
  'color: rgb(1, 2, 3); font: italic 300 17px / 23px monospace; letter-spacing: 1px; word-spacing: 1px; text-align: right; text-transform: lowercase; text-indent: 1px'

class BrowserDefaults {
  private readonly frame = document.createElement('iframe')
  private readonly byTag = new Map<string, Map<string, string>>()

  constructor() {
    this.frame.setAttribute('aria-hidden', 'true')
    this.frame.style.cssText =
      'position: fixed; width: 0; height: 0; border: 0; visibility: hidden; pointer-events: none'
    document.documentElement.append(this.frame)
    // An empty frame is in quirks mode, where fields and tables have other defaults than on a page.
    try {
      const inside = this.frame.contentDocument
      inside?.open()
      inside?.write('<!doctype html><body></body>')
      inside?.close()
    } catch (error) {
      // A page may refuse any markup written by a script (Trusted Types).
      console.warn('Kalka Snapshot reads the browser defaults in quirks mode.', error)
    }
  }

  of(tag: string): Map<string, string> {
    return this.read(tag, false)
  }

  /**
   * The tag's values under a parent whose text looks like no default, so a tag that sets an
   * inherited property itself shows it: a button's black text equals a div's under a black
   * parent, but not under this one.
   */
  underMarkedParent(tag: string): Map<string, string> {
    return this.read(tag, true)
  }

  private read(tag: string, marked: boolean): Map<string, string> {
    const key = marked ? `${tag}|marked` : tag
    const known = this.byTag.get(key)
    if (known) return known
    const values = new Map<string, string>()
    const doc = this.frame.contentDocument
    const view = this.frame.contentWindow
    if (doc && view) {
      const parent = doc.createElement('div')
      if (marked) parent.style.cssText = MARKED_PARENT
      doc.body.append(parent)
      // A link is styled as one only with an address.
      const [name = 'div', link] = tag.split('[')
      const element = doc.createElement(name)
      if (link) element.setAttribute('href', '#')
      parent.append(element)
      const style = view.getComputedStyle(element)
      for (const property of PROPERTIES) values.set(property, style.getPropertyValue(property))
      parent.remove()
    }
    this.byTag.set(key, values)
    return values
  }

  release(): void {
    this.frame.remove()
  }
}

/** Whether anything turns, scales or moves the element: only then does its origin matter. */
function transformed(style: CSSStyleDeclaration): boolean {
  return statesOrigin([style.transform, style.translate, style.rotate, style.scale])
}

/** A value an animation left a hair away from its rest, which would only add noise. */
/** A transform matrix that moves nothing by more than half a pixel. */
function nearIdentity(value: string): boolean {
  const matrix = /^matrix\(([^)]*)\)$/.exec(value)
  if (!matrix) return false
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = (matrix[1] ?? '').split(',').map(Number)
  const unit = [a - 1, b, c, d - 1].every((part) => Math.abs(part) < 0.005)
  return unit && Math.abs(e) < 0.5 && Math.abs(f) < 0.5
}

function settled(property: string, value: string): string | null {
  if (property === 'opacity' && Number(value) >= 0.99) return null
  const faintBlur = /^blur\((0(\.\d+)?)px\)$/.test(value) && Number.parseFloat(value.slice(5)) < 0.2
  if (property === 'filter' && faintBlur) return null
  if (property === 'transform' && nearIdentity(value)) return null
  return value
}

/** Which of an element's sizes the copy writes. */
interface Sized {
  width: boolean
  height: boolean
}

/**
 * Which of an element's sizes the page's CSS sets rather than its content: each is set back to
 * `auto` for a moment, and a size that changes was the page's. The element's own style comes
 * back exactly as it was.
 */
function explicitSize(element: Element): Sized {
  if (!(element instanceof HTMLElement)) return { width: false, height: false }
  const before = { width: element.offsetWidth, height: element.offsetHeight }
  const attribute = element.getAttribute('style')
  const changes = (property: 'width' | 'height') => {
    element.style.setProperty(property, 'auto', 'important')
    const after = property === 'width' ? element.offsetWidth : element.offsetHeight
    if (attribute === null) element.removeAttribute('style')
    else element.setAttribute('style', attribute)
    return Math.abs(after - before[property]) > 0.5
  }
  return { width: changes('width'), height: changes('height') }
}

/**
 * The declarations an element's copy needs: every property where the page's value differs from
 * what the browser would give that tag on its own. An inherited property is written where it
 * changes from the parent, or where the browser styles the tag itself (a heading's weight, a
 * link's color), since the copy cannot count on the parent there.
 */
/** What the copy may leave out because the pasted element gets it anyway. */
interface Baseline {
  style: CSSStyleDeclaration
  parent: CSSStyleDeclaration | null
  own: Map<string, string>
  plain: Map<string, string>
  /** The tag's and a div's values under a parent styled like no default. */
  ownMarked: Map<string, string>
  plainMarked: Map<string, string>
}

/** Letters are filled with the text's color, unless the page or a parent says otherwise. */
function fillFollowsColor({ style, parent }: Baseline): boolean {
  const follows = (of: CSSStyleDeclaration) =>
    of.getPropertyValue('-webkit-text-fill-color') === of.color
  return follows(style) && (!parent || follows(parent))
}

/** Whether a property's value is what the pasted element would get without being told. */
function given(property: string, value: string, base: Baseline): boolean {
  // Its default is the middle of each box, so the tag's own value says nothing about this one.
  if (property === 'transform-origin') return !transformed(base.style)
  if (property === '-webkit-text-fill-color') return fillFollowsColor(base)
  if (INHERITED.has(property)) {
    const tagSetsIt =
      base.own.get(property) !== base.plain.get(property) ||
      base.ownMarked.get(property) !== base.plainMarked.get(property)
    return !!base.parent && !tagSetsIt && base.parent.getPropertyValue(property) === value
  }
  if (property === 'display') return false
  // An empty box reads as 0px: one the page makes that size with content in it is not the same.
  if (property === 'width' || property === 'height') return value === 'auto'
  // What a flex or grid item has when nothing is said; elsewhere it reads as 0px.
  if ((property === 'min-width' || property === 'min-height') && value === 'auto') return true
  const own = base.own.get(property) ?? ''
  // The browser gives a paragraph or a heading margins that follow the size of its text.
  if (property.startsWith('margin-') && Number.parseFloat(own) !== 0)
    return own === value && base.own.get('font-size') === base.style.fontSize
  if (own === value) return true
  return LINES.test(property) && !drawsLine(value) && !drawsLine(own)
}

function declarations(
  style: CSSStyleDeclaration,
  parent: CSSStyleDeclaration | null,
  tag: string,
  defaults: BrowserDefaults,
  sized: Sized = { width: true, height: true }
): string {
  const base: Baseline = {
    style,
    parent,
    own: defaults.of(tag),
    plain: defaults.of('div'),
    ownMarked: defaults.underMarkedParent(tag),
    plainMarked: defaults.underMarkedParent('div')
  }
  const out: string[] = []
  for (const property of PROPERTIES) {
    // Other boxes size to their content and their layout, as on the page.
    if ((property === 'width' && !sized.width) || (property === 'height' && !sized.height)) continue
    const value = settled(property, style.getPropertyValue(property))
    if (!value || given(property, value, base)) continue
    out.push(`${property}: ${value}`)
  }
  return out.join('; ')
}

/** The text a `content` value draws, or null when the pseudo-element draws none. */
export function pseudoText(content: string): string | null {
  return contentText(content)
}

export function absolute(url: string): string {
  try {
    return new URL(url, document.baseURI).href
  } catch {
    return url
  }
}

interface Walk {
  layers: number
  images: number
  replaced: number
  families: Set<string>
  /** Starts each font stack with the family the page draws: see `fontStackRewriter`. */
  fonts: (declared: string) => string
  rules: string[]
  format: CaptureFormat
  /** Elements to keep even where the page does not show them, hidden: see `captureElement`. */
  keep: ReadonlySet<Element>
  defaults: BrowserDefaults
  /** Pictures of canvases that keep their pixels to themselves, such as WebGL ones. */
  canvases: ReadonlyMap<Element, string>
  /** Where each element sat at the page's own width: see `CaptureOptions.home`. */
  home: Home | null
  /** The page's CSS counters, counted the first time a pseudo-element draws one. */
  counters: () => ReturnType<typeof countDocument>
}

/** The place of each element under a root: its parent, and each parent's children in order. */
export interface Home {
  parent: ReadonlyMap<Element, Element>
  children: ReadonlyMap<Element, readonly Element[]>
}

/** Where every element under `root` sits now. */
export function homeOf(root: Element): Home {
  const parent = new Map<Element, Element>()
  const children = new Map<Element, Element[]>()
  for (const element of root.querySelectorAll('*')) {
    const above = element.parentElement
    if (!above) continue
    parent.set(element, above)
    children.set(above, [...(children.get(above) ?? []), element])
  }
  return { parent, children }
}

/** Whether the page moved an element out of the parent it had at its own width. */
function movedAway(element: Element, home: Home | null): boolean {
  const from = home?.parent.get(element)
  return from !== undefined && from !== element.parentElement
}

/**
 * The nodes to copy under `source`, in the order they had at the page's own width. A page's
 * script may move an element at a narrower width, such as a menu into a drawer: the element is
 * left out of where it went and written back where it was, hidden, so every copy keeps the same
 * elements in the same order.
 */
function nodesInPlace(source: Element, home: Home | null): Node[] {
  const drawn = drawnChildren(source)
  // The page moves what it wrote itself, not what a component draws.
  if (!home || source.shadowRoot || source instanceof HTMLSlotElement) return drawn
  const nodes = drawn.filter(
    (node) => !(node instanceof Element) || (home.parent.get(node) ?? source) === source
  )
  return backInPlace(nodes, home.children.get(source) ?? [])
}

/** How an element the page hides at this width is written: hidden, taking no room. */
const HIDDEN = 'display: block; visibility: hidden; position: absolute'

function applyStyle(target: Element, style: string, walk: Walk): void {
  if (!style) return
  if (walk.format === 'kalka') {
    target.setAttribute('style', style)
    return
  }
  const name = `k${walk.rules.length + 1}`
  walk.rules.push(`.${name} { ${style} }`)
  target.setAttribute('class', name)
}

function pseudo(
  source: Element,
  which: '::before' | '::after',
  parent: CSSStyleDeclaration,
  walk: Walk
): Element | null {
  const style = getComputedStyle(source, which)
  const content = style.getPropertyValue('content')
  // Line numbers and list steps: the number the page's counters drew there.
  const counters = countsWithCounters(content) ? walk.counters()(source, which) : null
  const text = contentText(content, source, counters)
  if (text === null) return null
  const span = document.createElement('span')
  span.textContent = text
  applyStyle(span, declarations(style, parent, 'span', walk.defaults), walk)
  walk.layers++
  return span
}

const PLACEHOLDER_STYLE =
  'display: flex; align-items: center; justify-content: center; background-color: #E4E6EE; color: #4A4F63; font-size: 12px'

/** A stand-in that keeps the place and size of a part that cannot come along. */
function placeholder(source: Element, label: string, walk: Walk): Element {
  const box = source.getBoundingClientRect()
  const div = document.createElement('div')
  div.textContent = label
  applyStyle(div, `width: ${box.width}px; height: ${box.height}px; ${PLACEHOLDER_STYLE}`, walk)
  walk.replaced++
  walk.layers++
  return div
}

/** Parts that cannot come along as they are: frames, videos without a poster and canvases. */
function copyReplaced(
  source: Element,
  style: CSSStyleDeclaration,
  parent: CSSStyleDeclaration | null,
  walk: Walk
): Element | null {
  if (source instanceof HTMLIFrameElement) return placeholder(source, absolute(source.src), walk)
  if (source instanceof HTMLVideoElement && !source.poster)
    return placeholder(source, 'Video', walk)
  if (!(source instanceof HTMLCanvasElement)) return null
  try {
    const image = document.createElement('img')
    image.src = walk.canvases.get(source) ?? source.toDataURL('image/png')
    applyStyle(image, finalDeclarations(declarations(style, parent, 'img', walk.defaults)), walk)
    walk.layers++
    walk.images++
    return image
  } catch {
    return placeholder(source, 'Canvas', walk)
  }
}

/**
 * What stands for a part that cannot come along with its own markup, at the size it has on the
 * page; null for the others.
 */
export function copyReplacement(source: Element, shots?: Shots): Element | null {
  const isMedia =
    source instanceof HTMLIFrameElement ||
    source instanceof HTMLVideoElement ||
    source instanceof HTMLCanvasElement
  if (!isMedia) return null
  const { width, height } = getComputedStyle(source)
  const size = `width: ${width}; height: ${height}`
  const picture = pictureOf(source, shots)
  if (picture) {
    const image = document.createElement('img')
    image.src = picture
    image.style.cssText = `${size}; object-fit: ${getComputedStyle(source).objectFit}`
    image.className = source.className
    return image
  }
  const div = document.createElement('div')
  div.className = source.className
  div.textContent = source instanceof HTMLIFrameElement ? absolute(source.src) : 'Video'
  div.style.cssText = `${size}; ${PLACEHOLDER_STYLE}`
  return div
}

/** The picture a video or a canvas shows; null where there is none, or the page may not read it. */
function pictureOf(source: Element, shots?: Shots): string | null {
  if (source instanceof HTMLVideoElement) return source.poster ? absolute(source.poster) : null
  if (!(source instanceof HTMLCanvasElement)) return null
  try {
    return shots?.canvases.get(source) ?? source.toDataURL('image/png')
  } catch {
    return null
  }
}

/**
 * What only means something on the page: names for its styles and scripts, which may also hold
 * what the site keeps about the visit, and the focus a field would take in the copy.
 */
const PAGE_ATTRIBUTE = /^(?:on.*|data-.*|id|class|style|autofocus)$/

/** Keeps only attributes that mean something outside the page: no handlers, ids or page styles. */
function copyAttributes(copy: Element, source: Element, walk: Walk): void {
  for (const name of copy.getAttributeNames()) {
    if (PAGE_ATTRIBUTE.test(name)) {
      copy.removeAttribute(name)
    }
  }
  if (copy instanceof HTMLImageElement && source instanceof HTMLImageElement) {
    copy.src = absolute(source.currentSrc || source.src)
    for (const name of ['srcset', 'sizes', 'loading']) copy.removeAttribute(name)
    walk.images++
  }
  if (copy instanceof HTMLAnchorElement && source instanceof HTMLAnchorElement) {
    copy.href = source.href
  }
  if (copy instanceof HTMLInputElement && source instanceof HTMLInputElement) {
    if (source.type === 'password') copy.removeAttribute('value')
    else copy.setAttribute('value', source.value)
  }
  // A layer keeps the page's name for it: Kalka names layers after their classes.
  if (walk.format === 'kalka' && source.classList.length > 0) {
    copy.setAttribute('class', [...source.classList].join(' '))
  }
}

/**
 * How an SVG sits among its siblings, which the page's stylesheets set and which do not come
 * along: an icon beside wrapping text keeps its size only with `flex-shrink: 0`, and one centred
 * with `translate(-50%)` its place only with its transform.
 */
const SVG_PLACEMENT: readonly string[] = [
  'display',
  'position',
  'top',
  'right',
  'bottom',
  'left',
  'z-index',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'align-self',
  'justify-self',
  'flex-grow',
  'flex-shrink',
  'flex-basis',
  'order',
  'grid-column',
  'grid-row',
  'opacity',
  'transform',
  'translate',
  'rotate',
  'scale',
  'transform-origin'
]

/** The element a copy starts from, before its attributes, style and children. */
function emptyCopy(source: Element): Node {
  // A video is its poster, and the page's body a box that pasted markup can hold.
  if (source instanceof HTMLVideoElement)
    return Object.assign(document.createElement('img'), {
      src: absolute(source.poster)
    })
  return pageRoot(source.localName) ? document.createElement('div') : source.cloneNode(false)
}

/** An SVG keeps its own markup at its size; its paint is in its attributes. */
function copySVG(source: Element, style: CSSStyleDeclaration, walk: Walk): Element | null {
  if (source.tagName.toLowerCase() !== 'svg') return null
  const svg = source.cloneNode(true)
  if (!(svg instanceof Element)) return null
  const box = source.getBoundingClientRect()
  svg.setAttribute('width', String(box.width))
  svg.setAttribute('height', String(box.height))
  const base = walk.defaults.of('svg')
  const placement = SVG_PLACEMENT.flatMap((property) => {
    if (property === 'transform-origin' && !transformed(style)) return []
    const value = settled(property, style.getPropertyValue(property))
    return value && base.get(property) !== value ? [`${property}: ${value}`] : []
  })
  applyStyle(svg, finalDeclarations([`color: ${style.color}`, ...placement].join('; ')), walk)
  paintSVG(source, svg)
  bringReferences(svg)
  return svg
}

/** The ids an SVG's parts point to: `<use href="#id">` and paints and clips as `url(#id)`. */
export function svgReferences(markup: string): string[] {
  const ids = new Set<string>()
  for (const match of markup.matchAll(
    /(?:xlink:)?href="#([^"]+)"|url\((?:&quot;|["'])?#([^"')&]+)/g
  )) {
    const id = match[1] ?? match[2]
    if (id) ids.add(id)
  }
  return [...ids]
}

/**
 * Brings into an SVG's copy what it points to elsewhere on the page: an icon drawn with
 * `<use href="#icon">` from a sprite the page keeps in another `<svg>`, or a gradient or clip
 * defined there. Without them, the copy draws nothing where the page drew the icon.
 */
export function bringReferences(copy: Element): void {
  const defs = document.createElementNS(SVG_NAMESPACE, 'defs')
  const pending = svgReferences(copy.outerHTML)
  const brought = new Set<string>()
  for (let id = pending.shift(); id !== undefined; id = pending.shift()) {
    if (brought.has(id) || copy.querySelector(`[id="${CSS.escape(id)}"]`)) continue
    const original = document.getElementById(id)
    if (!original || original.namespaceURI !== SVG_NAMESPACE) continue
    const clone = original.cloneNode(true)
    if (!(clone instanceof Element)) continue
    paintSVG(original, clone)
    defs.append(clone)
    brought.add(id)
    pending.push(...svgReferences(clone.outerHTML))
  }
  if (defs.childElementCount > 0) copy.prepend(defs)
}

/** The paint an SVG's shapes take from the page's stylesheets, which do not come along. */
const SVG_PAINT = [
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-opacity',
  'opacity'
] as const

/** Writes each shape's computed paint on its copy, so the drawing looks as it did on the page. */
function paintSVG(source: Element, copy: Element): void {
  const sources = [...source.querySelectorAll('*')]
  const copies = [...copy.querySelectorAll('*')]
  sources.forEach((shape, index) => {
    const target = copies[index]
    if (!target || target.localName !== shape.localName) return
    const style = getComputedStyle(shape)
    const paint = SVG_PAINT.map((property) => `${property}: ${style.getPropertyValue(property)}`)
    const own = target.getAttribute('style')
    target.setAttribute('style', [...(own ? [own] : []), ...paint].join('; '))
  })
}

/** Where a button's text stands, as the main axis of a flex row says it. */
const TEXT_ON_AXIS: Record<string, string> = { left: 'flex-start', right: 'flex-end' }

/**
 * The browser centres a button's content; the copy says so, as layers do not. A button in a line
 * of text stays in it. One that mixes words and other elements keeps the browser's own layout: as
 * flex items they would lose the spaces between them.
 */
function centredButton(source: Element, style: CSSStyleDeclaration, declared: string): string {
  if (/flex|grid/.test(style.display)) return declared
  const parts = [...source.childNodes].filter(
    (node) =>
      node instanceof Element || (node.nodeType === Node.TEXT_NODE && node.nodeValue?.trim())
  )
  if (parts.length > 1) return declared
  const written = parseDeclarations(declared)
  written.set('display', style.display.startsWith('inline') ? 'inline-flex' : 'flex')
  written.set('align-items', 'center')
  written.set('justify-content', TEXT_ON_AXIS[style.textAlign] ?? 'center')
  return writeDeclarations(written)
}

/** A page may take a scrollbar away with a rule only WebKit and Chrome read. */
function withoutHiddenScrollbar(source: Element, style: CSSStyleDeclaration, declared: string) {
  if (!/auto|scroll/.test(style.overflow) || style.scrollbarWidth !== 'auto') return declared
  if (getComputedStyle(source, '::-webkit-scrollbar').display !== 'none') return declared
  return `${declared}; scrollbar-width: none`
}

/** The styles written on an element's copy. */
function elementStyle(
  source: Element,
  style: CSSStyleDeclaration,
  parent: CSSStyleDeclaration | null,
  defaults: BrowserDefaults
): string {
  const tag = source.tagName.toUpperCase()
  // An empty box, such as an icon's or a divider's, has no content to size it: it keeps its own.
  const empty = source.children.length === 0 && !source.textContent?.trim()
  // A positioned box gets its four offsets as the browser resolved them; together they would
  // set its size, so it keeps the size it had, which also puts it back where it was.
  const placed = style.position === 'absolute' || style.position === 'fixed'
  const key = source.localName === 'a' && source.hasAttribute('href') ? 'a[href]' : source.localName
  const own = SIZED.has(tag) || empty || placed
  const fixed = own ? { width: true, height: true } : explicitSize(source)
  const stated = declarations(style, parent, key, defaults, fixed)
  const declared = withoutHiddenScrollbar(source, style, stated)
  return tag === 'BUTTON' ? centredButton(source, style, declared) : declared
}

/** The families an element's font stack names; the page may draw with any it loaded. */
function families(style: CSSStyleDeclaration): string[] {
  return style.fontFamily
    .split(',')
    .map((family) => family.trim().replace(/^["']|["']$/g, ''))
    .filter((family) => family !== '')
}

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'

/** An element's children copied in its place, for a box the page does not draw. */
function copyChildren(source: Element, parent: CSSStyleDeclaration | null, walk: Walk): Node {
  const fragment = document.createDocumentFragment()
  for (const child of nodesInPlace(source, walk.home)) {
    const copied = copyNode(child, parent, walk)
    if (copied) fragment.append(copied)
  }
  return fragment
}

/** Text kept for screen readers only, in a box of a pixel that clips it: it would show on a layer. */
function screenReaderOnly(source: Element, style: CSSStyleDeclaration): boolean {
  const box = source.getBoundingClientRect()
  return box.width <= 1 && box.height <= 1 && (style.overflow === 'hidden' || style.clip !== 'auto')
}

/**
 * Whether a tag is the page's own root. Pasted markup cannot hold a second `<body>`: a parser
 * drops the tag with its width, font and background, so the copy of one is a plain box.
 */
export function pageRoot(localName: string): boolean {
  return localName === 'body' || localName === 'html'
}

function copyNode(source: Node, parent: CSSStyleDeclaration | null, walk: Walk): Node | null {
  if (source.nodeType === Node.TEXT_NODE) return document.createTextNode(source.textContent ?? '')
  if (!(source instanceof Element) || DROPPED_TAGS.has(source.tagName)) return null
  const style = getComputedStyle(source)
  // A box the page does not draw passes its children on: they come along without it.
  if (style.display === 'contents' && source.namespaceURI !== SVG_NAMESPACE)
    return copyChildren(source, parent, walk)
  if (screenReaderOnly(source, style)) return null
  const hidden = style.display === 'none' || movedAway(source, walk.home)
  if (hidden && !walk.keep.has(source)) return null
  const replaced = copyReplaced(source, style, parent, walk)
  if (replaced) return replaced
  const picture =
    source instanceof HTMLPictureElement ? copyPicture(source, style, parent, walk) : null
  if (picture) {
    applyStyle(picture.copy, hiddenWhere(picture.declared, hidden), walk)
    return picture.copy
  }

  const copy = emptyCopy(source)
  if (!(copy instanceof Element)) return null
  walk.layers++
  copyAttributes(copy, source, walk)
  if (style.backgroundImage.includes('url(')) walk.images++
  for (const family of families(style)) walk.families.add(family)
  if (source.namespaceURI === SVG_NAMESPACE) return copySVG(source, style, walk)

  const declared = walk.fonts(finalDeclarations(elementStyle(source, style, parent, walk.defaults)))
  applyStyle(copy, hiddenWhere(declared, hidden), walk)
  fillChildren(copy, source, style, walk)
  return copy
}

/** An element's declarations, written hidden where the page hides it at this width. */
function hiddenWhere(declared: string, hidden: boolean): string {
  return hidden ? `${declared.replace(/(^|; )display: none/, '$1')}; ${HIDDEN}` : declared
}

/**
 * A `<picture>` as the one image it shows: its `<img>` with the file the browser chose, named
 * after the picture and placed as the picture is, so the picture and its image are one layer.
 * A positioned picture takes the image's box, where the image is smaller than it.
 */
function copyPicture(
  source: HTMLPictureElement,
  style: CSSStyleDeclaration,
  parent: CSSStyleDeclaration | null,
  walk: Walk
): { copy: Element; declared: string } | null {
  const image = [...source.children].find((child) => child instanceof HTMLImageElement)
  if (!(image instanceof HTMLImageElement)) return null
  const copy = image.cloneNode(false)
  if (!(copy instanceof HTMLImageElement)) return null
  walk.layers++
  copyAttributes(copy, image, walk)
  if (walk.format === 'kalka' && source.classList.length > 0)
    copy.setAttribute('class', [...source.classList].join(' '))
  const imageStyle = getComputedStyle(image)
  // A picture left inline draws no box of its own: the image is all there is.
  if (style.display === 'inline')
    return {
      copy,
      declared: finalDeclarations(elementStyle(image, imageStyle, style, walk.defaults))
    }
  const own = parseDeclarations(declarations(style, parent, 'img', walk.defaults))
  const outer = source.getBoundingClientRect()
  const inner = image.getBoundingClientRect()
  const positioned = style.position === 'absolute' || style.position === 'fixed'
  const smaller = inner.width < outer.width - 1 || inner.height < outer.height - 1
  const moved =
    positioned && smaller ? shifted(own, inner.left - outer.left, inner.top - outer.top) : null
  const box = moved ?? own
  if (moved) {
    box.set('width', `${inner.width}px`)
    box.set('height', `${inner.height}px`)
    for (const [side, by] of [
      ['right', outer.right - inner.right],
      ['bottom', outer.bottom - inner.bottom]
    ] as const) {
      const value = own.get(side)
      if (value !== undefined) box.set(side, `${Number.parseFloat(value) + by}px`)
    }
  }
  for (const property of ['object-fit', 'object-position'] as const)
    box.set(property, imageStyle.getPropertyValue(property))
  if (Number(imageStyle.opacity) === 0) box.set('opacity', '0')
  return { copy, declared: finalDeclarations(writeDeclarations(box)) }
}

/** A copy's content: its pseudo-elements, and what the page draws between them. */
function fillChildren(
  copy: Element,
  source: Element,
  style: CSSStyleDeclaration,
  walk: Walk
): void {
  const before = pseudo(source, '::before', style, walk)
  if (before) copy.append(before)
  for (const child of nodesInPlace(source, walk.home)) {
    const copied = copyNode(child, style, walk)
    if (copied) copy.append(copied)
  }
  const after = pseudo(source, '::after', style, walk)
  if (after) copy.append(after)
}

/** Every `@font-face` rule of a list, including those inside `@media`, `@supports` or `@layer`. */
function faceRules(rules: CSSRuleList, out: CSSFontFaceRule[]): void {
  for (const rule of rules) {
    if (rule instanceof CSSFontFaceRule) out.push(rule)
    else if (rule instanceof CSSGroupingRule) faceRules(rule.cssRules, out)
  }
}

/** Where the web font stylesheets Kalka reads come from. */
const WEB_FONT_STYLESHEET_HOST = 'fonts.googleapis.com'

/** A web font stylesheet the page links from another site, which hides its rules from the page. */
export function webFontLink(href: string | null): string | null {
  if (!href) return null
  try {
    if (new URL(href).hostname !== WEB_FONT_STYLESHEET_HOST) return null
  } catch {
    return null
  }
  return `<link rel="stylesheet" href="${href.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}">`
}

/**
 * The page's `@font-face` rules for the families the copy uses, with absolute URLs, and links to
 * the web font stylesheets whose rules the page cannot read, such as Google Fonts': without them
 * Kalka measures the text in a fallback font and wraps it where the page does not.
 */
export function fontFaces(used: Set<string>): { faces: string[]; links: string[] } {
  // A stack may spell a family unlike its rule does: CSS matches them whatever the case.
  const families = new Set([...used].map((family) => family.toLowerCase()))
  const faces = new Set<string>()
  const links = new Set<string>()
  for (const sheet of document.styleSheets) {
    const rules: CSSFontFaceRule[] = []
    try {
      faceRules(sheet.cssRules, rules)
    } catch {
      // A stylesheet from another site hides its rules.
      const link = webFontLink(sheet.href)
      if (link) links.add(link)
      // Read again where its site allows it: see `readHiddenSheets`.
      for (const face of hiddenFaces(sheet.href))
        if (families.has(face.family.toLowerCase())) faces.add(face.rule)
      continue
    }
    const base = sheet.href ?? document.baseURI
    for (const rule of rules) {
      const family = rule.style
        .getPropertyValue('font-family')
        .trim()
        .replace(/^["']|["']$/g, '')
      if (!families.has(family.toLowerCase())) continue
      faces.add(
        rule.cssText.replace(/url\((["']?)([^"')]+)\1\)/g, (_match, quote: string, url: string) => {
          try {
            return `url(${quote}${new URL(url, base).href}${quote})`
          } catch {
            return `url(${quote}${url}${quote})`
          }
        })
      )
    }
  }
  return { faces: [...faces], links: [...links] }
}

/** What a copy can take besides the markup. */
export interface CaptureOptions {
  /**
   * Elements to write even where the page hides them, as hidden layers, so copies made at
   * several widths have the same elements in the same order.
   */
  keep?: ReadonlySet<Element>
  /** What the screen showed: the backdrop behind the element and its unreadable canvases. */
  shots?: Shots
  /**
   * Where the elements sat at the page's own width, for a copy made at another: an element the
   * page moved since is written where it was, hidden.
   */
  home?: Home
}

/** Copies an element as standalone HTML. */
export function captureElement(
  element: Element,
  format: CaptureFormat,
  { keep = new Set(), shots, home }: CaptureOptions = {}
): Capture {
  const defaults = new BrowserDefaults()
  let counted: ReturnType<typeof countDocument> | null = null
  const walk: Walk = {
    keep,
    home: home ?? null,
    defaults,
    canvases: shots?.canvases ?? new Map(),
    layers: 0,
    images: 0,
    replaced: 0,
    families: new Set(),
    fonts: fontStackRewriter(),
    rules: [],
    format,
    counters: () => {
      counted ??= countDocument(document.documentElement)
      return counted
    }
  }
  // The root is copied without a parent, so it carries every inherited text style it had.
  const copy = copyNode(element, null, walk)
  const container = document.createElement('div')
  if (copy instanceof Element) {
    const root = pageRoot(element.localName)
    const extra = rootDeclarations(element, {
      wholePage: root,
      tall: explicitSize(element).height,
      backdrop: shots?.backdrop ?? null
    })
    if (shots?.backdrop) walk.images++
    if (format === 'kalka') {
      const written = copy.getAttribute('style')
      const own = written && root ? unscrolled(written) : written
      copy.setAttribute('style', [...(own ? [own] : []), ...extra].join('; '))
    } else {
      if (root) extra.push(...UNSCROLLED)
      walk.rules.push(`.k-root { ${extra.join('; ')} }`)
      copy.classList.add('k-root')
    }
    copy.setAttribute('data-kalka-source', location.href)
    container.append(copy)
  }
  defaults.release()
  const { faces, links } = fontFaces(walk.families)
  const sheet = [...faces, ...walk.rules].join('\n')
  const html = `${links.map((link) => `${link}\n`).join('')}${sheet ? `<style>\n${sheet}\n</style>\n` : ''}${container.innerHTML}`
  return {
    html,
    layers: walk.layers,
    images: walk.images,
    fonts: [...walk.families].filter(
      (family) =>
        faces.some((face) => face.includes(family)) ||
        links.some((link) => link.includes(`family=${family.replaceAll(' ', '+')}`))
    ),
    replaced: walk.replaced
  }
}
