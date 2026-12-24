import type { Element } from '@xmldom/xmldom'

import type { Size } from '@kalka/scene-graph/primitives'

import type {
  IconPathInfo,
  SVGClipPathRegion,
  SVGContent,
  SVGElementLayer,
  SVGTextInfo
} from '#core/icons/types'
import { nestedViewport } from '#core/vector/vectorize/svg/transform'

import { elementIdOf, isElement, tagOf } from './dom'
import { isShape, outlineOf, radiusOf } from './outline'
import {
  dashesIn,
  INITIAL_STYLE,
  numberIn,
  numberOf,
  opacityIn,
  ownStyle,
  paintIn,
  styleOf,
  type SVGStyle
} from './style'
import { textPieces } from './text'

/** Elements that only hold what others refer to. Of these, `<use>` can only draw a symbol. */
const HOLDERS = new Set(['defs', 'clipPath', 'marker', 'mask', 'pattern', 'symbol'])

/** Elements with a box of their own that what is in them is fitted in. */
const BOXES = new Set(['svg', 'symbol'])

/** How many copies within copies are drawn: a few lines of `<use>` can ask for a billion. */
const NESTED_COPIES = 100_000

/** What an element gets from those around it. */
interface Surroundings {
  style: SVGStyle
  transform: string | null
  /** The clips and layers around the element, outermost first. */
  clipPaths: SVGClipPathRegion[]
  elements: SVGElementLayer[]
  /** The size of the box the element is in, which lengths in percent are a share of, if any. */
  viewport: Size | null
  /** The `<use>` that draws the element, if one does. */
  use?: Element
  /** Whether a reference draws the element. Its id then names the original, not this copy. */
  isCopy: boolean
}

/** The box of an SVG that says no size of its own, as browsers give it. */
const UNSIZED: Size = { width: 300, height: 150 }

const NOTHING = {
  style: INITIAL_STYLE,
  transform: null,
  clipPaths: [],
  elements: [],
  viewport: null
}

const reading = (element: Element) => (name: string) => element.getAttribute(name) || null

function joinTransforms(outer: string | null, inner: string | null): string | null {
  return outer && inner ? `${outer} ${inner}` : (inner ?? outer)
}

/** Walks an SVG once, in drawing order, and writes down each shape and text it draws. */
class SVGReader {
  readonly paths: IconPathInfo[] = []
  readonly texts: SVGTextInfo[] = []
  readonly #root: Element
  readonly #byId: ReadonlyMap<string, Element>
  /** The elements being read, from the root in. A copy of one of them would never end. */
  readonly #open = new Set<Element>()
  #layers = 0
  #nestedCopies = 0

  /** `root` is the element to read: the whole drawing, or a clip of it. */
  constructor(root: Element, byId: ReadonlyMap<string, Element>) {
    this.#root = root
    this.#byId = byId
  }

  read(around: Surroundings): this {
    this.#read(this.#root, around)
    return this
  }

  #read(element: Element, around: Surroundings): void {
    this.#open.add(element)
    this.#draw(element, around)
    this.#open.delete(element)
  }

  #draw(element: Element, around: Surroundings): void {
    const tag = tagOf(element)
    const box = this.#boxOf(element, around)
    // What the outermost SVG does is left to who draws it, for the size it is drawn at.
    const fit = (around.viewport && box?.transform) ?? null
    const own = joinTransforms(around.transform, element.getAttribute('transform'))
    const transform = joinTransforms(own, fit)
    const viewport = box?.size ?? around.viewport
    const clip = this.#clipOf(element, transform)
    const clipPaths = clip ? [...around.clipPaths, clip] : around.clipPaths
    const style = styleOf(element, around.style)
    const inside = { ...around, style, transform, clipPaths, viewport, use: undefined }
    const layered = (kind: SVGElementLayer['kind']): Surroundings => {
      const layer: SVGElementLayer = {
        key: this.#layers++,
        kind,
        name: around.isCopy ? null : element.getAttribute('id') || null,
        opacity: opacityIn(ownStyle(element)('opacity')),
        clip: clip && clipPaths.length - 1,
        element: elementIdOf(element),
        transform,
        tag,
        radius: tag === 'rect' ? radiusOf(element) : undefined
      }
      return { ...inside, elements: [...around.elements, layer] }
    }

    if (tag === 'text') return this.#addText(element, inside, () => layered('shape'))
    if (isShape(tag)) return this.#addPath(outlineOf(tag, element), layered('shape'))

    // Of the containers, only `<g>` always gives a layer. Others need a reason: a clip, or an
    // opacity.
    const group = layered('group')
    const within = clip || this.#isLayer(element) ? group : inside
    if (tag === 'use') this.#follow(element, within)
    else
      for (const child of element.childNodes)
        if (isElement(child) && !HOLDERS.has(tagOf(child))) this.#read(child, within)
  }

  #isLayer(element: Element): boolean {
    const tag = tagOf(element)
    if (tag === 'g' || (tag === 'use' && elementIdOf(element) !== undefined)) return true
    return element !== this.#root && opacityIn(ownStyle(element)('opacity')) !== 1
  }

  /** The box of its own that an SVG in another, or a symbol, draws in. */
  #boxOf(element: Element, { viewport, use }: Surroundings) {
    // The root only wraps the markup, which may be a whole SVG.
    if (element === this.#root || !BOXES.has(tagOf(element))) return null
    return nestedViewport(reading(element), viewport ?? UNSIZED, use && reading(use))
  }

  #addPath(d: string | null, around: Surroundings): void {
    if (d) this.paths.push(pathOf(d, around))
  }

  #addText(element: Element, inside: Surroundings, layered: () => Surroundings): void {
    const pieces = textPieces(element, inside.style)
    if (pieces.length > 0)
      this.texts.push({ pieces, pathIndex: this.paths.length, ...placed(layered()) })
  }

  /** Draws what a `<use>` refers to, moved to its place, unless it is being drawn already. */
  #follow(use: Element, around: Surroundings): void {
    const [x, y] = [numberOf(use, 'x'), numberOf(use, 'y')]
    const move = x === 0 && y === 0 ? null : `translate(${x} ${y})`
    const href = use.getAttribute('href') ?? use.getAttribute('xlink:href')
    const target = href?.startsWith('#') ? this.#byId.get(href.slice(1)) : undefined
    if (!target || this.#open.has(target)) return
    const tag = tagOf(target)
    if (HOLDERS.has(tag) && tag !== 'symbol') return
    if (around.isCopy && ++this.#nestedCopies > NESTED_COPIES) return
    const transform = joinTransforms(around.transform, move)
    this.#read(target, { ...around, transform, use, isCopy: true })
  }

  /** The region of the `<clipPath>` that an element's `clip-path` names. Nothing clips a clip. */
  #clipOf(element: Element, transform: string | null): SVGClipPathRegion | null {
    if (tagOf(this.#root) === 'clipPath') return null
    const reference = element.getAttribute('clip-path')?.trim() ?? ''
    const id = /^url\(\s*['"]?#([^'")\s]+)['"]?\s*\)$/.exec(reference)?.[1]
    const target = id === undefined ? undefined : this.#byId.get(id)
    if (id === undefined || !target || tagOf(target) !== 'clipPath') return null

    const fitsBox = target.getAttribute('clipPathUnits') === 'objectBoundingBox'
    const { paths } = new SVGReader(target, this.#byId).read({
      ...NOTHING,
      style: { ...INITIAL_STYLE, fill: '#000000' },
      transform: fitsBox ? null : transform,
      isCopy: true
    })
    return {
      id,
      units: fitsBox ? 'objectBoundingBox' : 'userSpaceOnUse',
      paths: paths.map((path) => ({
        d: path.d,
        fillRule: path.fillRule,
        transform: path.transform
      }))
    }
  }
}

function placed({ transform, clipPaths, elements }: Surroundings) {
  return { transform, elements, clipPaths: clipPaths.length > 0 ? clipPaths : undefined }
}

function strokeIn(style: Surroundings['style']): IconPathInfo['stroke'] {
  const paint = paintIn(style.stroke)
  if (paint === null) return null
  return {
    paint,
    opacity: opacityIn(style['stroke-opacity']),
    width: numberIn(style['stroke-width'], 1),
    linecap: style['stroke-linecap'],
    linejoin: style['stroke-linejoin'],
    dashes: dashesIn(style['stroke-dasharray'])
  }
}

function pathOf(d: string, around: Surroundings): IconPathInfo {
  const { style } = around
  return {
    d,
    ...placed(around),
    fill: paintIn(style.fill),
    fillOpacity: opacityIn(style['fill-opacity']),
    fillRule: style['fill-rule'] === 'evenodd' ? 'EVENODD' : 'NONZERO',
    stroke: strokeIn(style)
  }
}

/** The shapes and text that an SVG element draws. */
export function readSVG(root: Element): SVGContent {
  const byId = new Map<string, Element>()
  for (const element of Array.from(root.getElementsByTagName('*'))) {
    const id = element.getAttribute('id')
    if (id) byId.set(id, element)
  }
  const { paths, texts } = new SVGReader(root, byId).read({ ...NOTHING, isCopy: false })
  return { paths, texts }
}
