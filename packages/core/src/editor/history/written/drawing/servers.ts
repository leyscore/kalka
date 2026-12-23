import { isEqual } from 'es-toolkit'

import type { HTMLElementNode, HTMLSource } from '@kalka/engine'
import type { Fill, GradientStop } from '@kalka/scene-graph'
import { colorToHex } from '@kalka/scene-graph/color'
import Matrix, { type Mat3 } from '@kalka/scene-graph/matrix'

import { renderSVGNode, svg, type SVGNode } from '#core/io/formats/svg/node'
import { svgMatrix } from '#core/vector/vectorize/svg/transform'

import { UNPLACED, type DrawingCode } from './code'
import type { DrawingTarget } from './paint'

export type PaintName = 'fill' | 'stroke'

const REFERENCE = /url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/g

/** The ids that a value refers to: those in `url(#…)`, and that of a `href`. */
const namesIn = (value: string): string[] => [
  ...Array.from(value.matchAll(REFERENCE), ([, name]) => name),
  ...(value.startsWith('#') ? [value.slice(1)] : [])
]

/** An element of the page that paints shapes, such as a gradient. */
interface Server {
  element: HTMLElementNode
  /** Whether it is one shape's alone, which can then change it. */
  isOwn: boolean
}

const attributeOf = ({ attributes = {} }: HTMLElementNode, name: string): string | undefined =>
  attributes[name] ?? attributes[name.toLowerCase()]

/** What the elements of a page refer to by id, read once until a gradient is added. */
export class PageReferences {
  private known: { byId: Map<string, HTMLElementNode>; uses: Map<string, number> } | undefined

  constructor(
    private readonly source: HTMLSource,
    private readonly page: number
  ) {}

  private read() {
    if (this.known) return this.known
    const byId = new Map<string, HTMLElementNode>()
    const uses = new Map<string, number>()
    const use = (value: string, count: number) => {
      for (const name of namesIn(value)) uses.set(name, (uses.get(name) ?? 0) + count)
    }
    for (const element of this.source.elements(this.page)) {
      const { attributes = {} } = element
      if (attributes.id && !byId.has(attributes.id)) byId.set(attributes.id, element)
      for (const value of Object.values(attributes)) use(value, 1)
    }
    // A rule can be about any number of elements.
    for (const { declarations } of this.source.rules())
      for (const { value } of declarations) use(value, 2)
    this.known = { byId, uses }
    return this.known
  }

  named(name: string): HTMLElementNode | undefined {
    return this.read().byId.get(name)
  }

  uses(name: string): number {
    return this.read().uses.get(name) ?? 0
  }

  forget(): void {
    this.known = undefined
  }
}

/** What paints the fill or the stroke of an element, itself or one around it saying so. */
function serverOf({ code, references }: DrawingTarget, id: number, name: PaintName) {
  const said = code.said(id, name)
  if (!said) return null
  const reference = namesIn(said.value).at(0) ?? ''
  const element = references.named(reference)
  if (!element) return null
  return { element, isOwn: said.by === id && references.uses(reference) === 1 } satisfies Server
}

/** What a gradient says, itself or by the one its `href` leads to. */
function toldBy(references: PageReferences, server: HTMLElementNode, name: string) {
  const seen = new Set<HTMLElementNode>()
  let at: HTMLElementNode | undefined = server
  while (at && !seen.has(at)) {
    seen.add(at)
    const said = attributeOf(at, name)
    if (said !== undefined) return said
    const next = attributeOf(at, 'href') ?? attributeOf(at, 'xlink:href') ?? ''
    at = references.named(namesIn(next).at(0) ?? '')
  }
  return undefined
}

/** Whether a paint stays where it is in the coordinates of a shape, whatever numbers draw it. */
function isFixed({ references }: DrawingTarget, { element }: Server): boolean {
  const units = element.name?.toLowerCase() === 'pattern' ? 'patternUnits' : 'gradientUnits'
  return toldBy(references, element, units) === 'userSpaceOnUse'
}

/** The fill and the stroke of an element that a paint which stays where it is gives it. */
export function fixedPaints(target: DrawingTarget, id: number): PaintName[] {
  return (['fill', 'stroke'] as const).filter((name) => {
    const server = serverOf(target, id, name)
    return server !== null && isFixed(target, server)
  })
}

/** Puts a gradient in the SVG, and returns how a paint names it; null when the page refuses. */
export function addGradient(
  { code, source, references }: DrawingTarget,
  gradient: SVGNode
): string | null {
  const page = source.text
  let count = 1
  while (page.includes(`gradient-${count}`)) count++
  const html = withId(gradient, `gradient-${count}`)
  const children = source.elements(code.svg).filter(({ parent }) => parent === code.svg)
  const defs = children.find((child) => child.name === 'defs')
  const refused = defs
    ? source.edit({ op: 'insert', id: defs.id, before: null, html })
    : source.edit({
        op: 'insert',
        id: code.svg,
        before: children.find((child) => child.name)?.id ?? null,
        html: `<defs>${html}</defs>`
      })
  references.forget()
  return refused ? null : `url(#gradient-${count})`
}

const withId = (gradient: SVGNode, id: string) =>
  renderSVGNode({ ...gradient, attrs: { ...gradient.attrs, id } })

/** Has a new gradient paint one element. */
function paintBy(target: DrawingTarget, id: number, name: PaintName, gradient: SVGNode): void {
  const paint = addGradient(target, gradient)
  if (paint) target.code.present(id, name, paint)
  target.references.forget()
}

/** Has the gradients of a shape that was resized by its own numbers be resized as it was. */
export function resizePaints(
  target: DrawingTarget,
  id: number,
  names: readonly PaintName[],
  local: Mat3
): void {
  const { source, references } = target
  for (const name of names) {
    const server = serverOf(target, id, name)
    const tag = server?.element.name ?? ''
    if (!server || !/gradient$/i.test(tag)) continue
    const said = toldBy(references, server.element, 'gradientTransform')
    const was = said ? svgMatrix(said, UNPLACED) : Matrix.identity()
    const transform = matrixText(Matrix.multiply(local, was))
    if (server.isOwn) {
      source.edit({
        op: 'attribute',
        id: server.element.id,
        name: 'gradientTransform',
        value: transform
      })
      references.forget()
      continue
    }
    const { id: reference } = server.element.attributes ?? {}
    const own = svg(tag, { href: `#${reference}`, gradientTransform: transform })
    paintBy(target, id, name, own)
  }
}

function matrixText([xx, yx, x, xy, yy, y]: Mat3): string {
  const exact = (value: number) => Math.round(value * 1e5) / 1e5
  return `matrix(${[xx, xy, yx, yy, x, y].map(exact).join(' ')})`
}

/** Writes in place the stops that changed; false when not only their looks did. */
function writeStops(
  { code, source }: DrawingTarget,
  server: HTMLElementNode,
  was: Fill | undefined,
  now: Fill
): boolean {
  const from = was?.gradientStops ?? []
  const to = now.gradientStops ?? []
  const stops = source
    .elements(server.id)
    .filter(({ name, parent }) => name === 'stop' && parent === server.id)
  const isSameLine =
    was?.type === now.type &&
    isEqual(was.gradientTransform, now.gradientTransform) &&
    isEqual(was.gradientFocus, now.gradientFocus)
  if (!isSameLine || from.length !== to.length || stops.length !== to.length) return false
  if (was.gradientSpread !== now.gradientSpread && now.gradientSpread)
    code.write(server.id, 'spreadMethod', now.gradientSpread.toLowerCase())
  for (const [at, stop] of stops.entries()) writeStop(code, stop.id, from[at], to[at])
  return true
}

function writeStop(code: DrawingCode, id: number, was: GradientStop, now: GradientStop): void {
  const percent = (share: number) => `${Math.round(share * 1e4) / 100}%`
  if (was.position !== now.position) code.write(id, 'offset', percent(now.position))
  if (isEqual(was.color, now.color)) return
  code.present(id, 'stop-color', colorToHex({ ...now.color, a: 1 }))
  const opacity = Math.round(now.color.a * 1000) / 1000
  if (opacity !== 1 || code.says(id, 'stop-opacity'))
    code.present(id, 'stop-opacity', String(opacity))
}

/**
 * Has a gradient paint an element: in the stops of the one it has, in its place, or beside it
 * when something else uses that one.
 */
export function writeGradient(
  target: DrawingTarget,
  id: number,
  name: PaintName,
  { was, now, gradient }: { was: Fill | undefined; now: Fill; gradient: SVGNode }
): void {
  const { source } = target
  const server = serverOf(target, id, name)
  if (server?.isOwn) {
    if (writeStops(target, server.element, was, now)) return
    const html = withId(gradient, server.element.attributes?.id ?? '')
    if (!source.edit({ op: 'replace', id: server.element.id, html })) {
      target.references.forget()
      return
    }
  }
  paintBy(target, id, name, gradient)
}
