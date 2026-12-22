import { isEqual } from 'es-toolkit'

import type { HTMLSource } from '@kalka/engine'
import type { Fill, SceneGraph, SceneNode } from '@kalka/scene-graph'
import { colorToHex } from '@kalka/scene-graph/color'
import { isGradientFill } from '@kalka/scene-graph/gradient'

import { SVGDrawing } from '#core/io/formats/svg/drawing'
import { renderSVGNode, type SVGNode } from '#core/io/formats/svg/node'
import { gradientServer } from '#core/io/formats/svg/paint/gradient'

import type { DrawingCode } from './code'

/** The SVG in the code, the page it is in, and the document whose layers it is. */
export interface DrawingTarget {
  code: DrawingCode
  source: HTMLSource
  graph: SceneGraph
}

const REFERENCE = /^\s*url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/

/** The paint on top, the only one a shape in an SVG takes. */
const shown = <Paint extends Fill>(paints: readonly Paint[]) =>
  paints.findLast((paint) => paint.visible)

const percent = (value: number) => Math.round(value * 1000) / 1000

/** Writes a number that is 1 unless said, which goes without saying where nothing around does. */
function writeShare(code: DrawingCode, id: number, name: string, value: number): void {
  const isSaid = value !== 1 || !code.says(id, name)
  code.present(id, name, isSaid ? String(percent(value)) : null)
}

/** Puts a gradient in the SVG, in place of the one the shape had when nothing else uses it. */
function writeGradient(
  { code, source }: DrawingTarget,
  id: number,
  name: 'fill' | 'stroke',
  gradient: SVGNode
): void {
  const svg = code.svg
  const said = code.inline(id).get(name) ?? code.attribute(id, name) ?? ''
  const own = REFERENCE.exec(said)?.[1]
  const elements = source.elements(svg)
  const known = elements.find((element) => element.attributes?.id === own && own !== undefined)
  const uses = elements
    .flatMap((element) => Object.values(element.attributes ?? {}))
    .filter((value) => own !== undefined && value.includes(`#${own}`))
  if (known && own !== undefined && uses.length === 1) {
    const html = renderSVGNode({ ...gradient, attrs: { ...gradient.attrs, id: own } })
    if (!source.edit({ op: 'replace', id: known.id, html })) return
  }
  const page = source.text
  let count = 1
  while (page.includes(`gradient-${count}`)) count++
  const html = renderSVGNode({ ...gradient, attrs: { ...gradient.attrs, id: `gradient-${count}` } })
  const children = code.children(svg)
  const defs = children.find((child) => child.name === 'defs')
  const refused = defs
    ? source.edit({ op: 'insert', id: defs.id, before: null, html })
    : source.edit({
        op: 'insert',
        id: svg,
        before: children.at(0)?.id ?? null,
        html: `<defs>${html}</defs>`
      })
  if (!refused) code.present(id, name, `url(#gradient-${count})`)
}

function writeColor(
  target: DrawingTarget,
  id: number,
  name: 'fill' | 'stroke',
  layer: SceneNode,
  was: Fill | undefined,
  now: Fill | undefined
): void {
  const { code, graph } = target
  if (isEqual(was, now)) return
  if (!now) {
    code.present(id, name, 'none')
    return
  }
  let opacity = now.opacity
  if (isGradientFill(now.type)) {
    if (!isEqual({ ...was, opacity }, now)) {
      const drawing = new SVGDrawing(graph, () => null, { colorSpace: 'srgb' })
      const gradient = gradientServer(now, layer, drawing)
      if (gradient) writeGradient(target, id, name, gradient)
    }
  } else if (now.type !== 'SOLID') return
  else if (was?.type !== 'SOLID' || !isEqual(was.color, now.color)) {
    code.present(id, name, colorToHex(now.color))
    opacity *= now.color.a
  }
  if (opacity !== (was?.opacity ?? 1)) writeShare(code, id, `${name}-opacity`, opacity)
}

const CAPS: Readonly<Record<string, string>> = { ROUND: 'round', SQUARE: 'square' }
const JOINS: Readonly<Record<string, string>> = { ROUND: 'round', BEVEL: 'bevel' }

/** A field that a layer has beside its stroke, of the two the one that was changed. */
function changed<Value>(was: [Value, Value], now: [Value, Value]): Value | undefined {
  const at = now.findIndex((value, index) => value !== was[index])
  return now[at]
}

function writeLine(
  { code }: DrawingTarget,
  id: number,
  was: SceneNode,
  now: SceneNode,
  scale: number
): void {
  const from = shown(was.strokes)
  const to = shown(now.strokes)
  if (!to) return
  const own = code.scaleIn(id)
  const width = code.round(to.weight / own)
  if (!from || code.round(from.weight / scale) !== width)
    code.present(id, 'stroke-width', String(width))
  const cap = changed([was.strokeCap, from?.cap], [now.strokeCap, to.cap])
  if (cap !== undefined) code.present(id, 'stroke-linecap', CAPS[cap] ?? 'butt')
  const join = changed([was.strokeJoin, from?.join], [now.strokeJoin, to.join])
  if (join !== undefined) code.present(id, 'stroke-linejoin', JOINS[join] ?? 'miter')
  const lengths = (pixels: readonly number[] | undefined, by: number) =>
    (pixels ?? []).map((length) => code.round(length / by)).join(' ')
  const dashes = lengths(to.dashPattern, own)
  if (lengths(from?.dashPattern, scale) !== dashes)
    code.present(id, 'stroke-dasharray', dashes || 'none')
}

/**
 * Writes how a shape, a group or a text of an SVG is painted. `scale` is how many pixels of the
 * layer `was` a length written in the element was.
 */
export function writePaint(
  target: DrawingTarget,
  id: number,
  was: SceneNode,
  now: SceneNode,
  scale: number
): void {
  const { code } = target
  writeColor(target, id, 'fill', now, shown(was.fills), shown(now.fills))
  writeColor(target, id, 'stroke', now, shown(was.strokes), shown(now.strokes))
  writeLine(target, id, was, now, scale)
  if (was.opacity !== now.opacity) writeShare(code, id, 'opacity', now.opacity)
  if (was.visible !== now.visible) code.present(id, 'display', now.visible ? null : 'none')
  if (was.cornerRadius !== now.cornerRadius && code.tag(id) === 'rect') {
    code.write(id, 'rx', now.cornerRadius / code.scaleIn(id) || null)
    if (code.says(id, 'ry')) code.write(id, 'ry', null)
  }
}
