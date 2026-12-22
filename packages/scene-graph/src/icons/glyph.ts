import { omit } from 'es-toolkit/object'

import type { Fill, SceneNode, Stroke, VectorNetwork } from '../types'
import { readIcon, readIconTint } from './model'

/** What reading an icon's paths needs of a graph. */
interface IconGraph {
  getChildren(id: string): SceneNode[]
}

/*
 * A glyph is described as JSON, and only the hash of it is kept, with the icon, in documents. So
 * what is described here, and in which order, has to stay: a change would make every icon placed
 * before it look edited.
 */

/** A number as a document that was saved and opened again has it, give or take some noise. */
function steady(value: number): number {
  return Math.round(Math.fround(value) * 1000) / 1000
}

/** Reads coordinates on one axis as parts of the width or height that they all span. */
function axisOf(coordinates: readonly number[]) {
  const stored = coordinates.map(Math.fround)
  const start = Math.min(...stored)
  const unit = 1 / (Math.max(...stored) - start || 1)
  const part = (value: number) => Math.round(value * unit * 1000) / 1000
  return {
    place: (value: number) => part(Math.fround(value) - start),
    length: (value: number) => part(Math.fround(value))
  }
}

/** A path's points as parts of its size, which are the same at any size it is given. */
function describeShape({ vertices, segments, regions }: VectorNetwork) {
  const x = axisOf(vertices.map((vertex) => vertex.x))
  const y = axisOf(vertices.map((vertex) => vertex.y))
  return {
    vertices: vertices.map(({ x: left, y: top, strokeCap = null, strokeJoin = null }) => [
      x.place(left),
      y.place(top),
      strokeCap,
      strokeJoin
    ]),
    segments: segments.map(({ start, end, tangentStart, tangentEnd }) => [
      start,
      end,
      ...[tangentStart, tangentEnd].flatMap((tangent) => [x.length(tangent.x), y.length(tangent.y)])
    ]),
    regions
  }
}

/** Whether a saved document can have a paint's field where the paint it was made from has none. */
function isImplied(field: string, value: unknown): boolean {
  if (Array.isArray(value)) return value.length === 0
  return value === undefined || (field === 'blendMode' && value === 'NORMAL')
}

/** A value in the one form that all of its equals have. */
function describe(value: unknown): unknown {
  if (typeof value === 'number') return steady(value)
  if (Array.isArray(value)) return value.map(describe)
  if (typeof value !== 'object' || value === null) return value
  const fields = Object.entries(value).filter(([field, held]) => !isImplied(field, held))
  fields.sort(([a], [b]) => a.localeCompare(b))
  return Object.fromEntries(fields.map(([field, held]) => [field, describe(held)]))
}

/** A path's paints, without the colors that the icon gives them. */
function describePaints(paints: ReadonlyArray<Fill | Stroke>, isTinted: boolean): unknown[] {
  return paints.map((paint) => {
    const { color, ...look } = 'weight' in paint ? omit(paint, ['weight']) : paint
    return describe(isTinted ? look : { ...look, color })
  })
}

/** A path as far as a person drew it. Where it is and how thick depend on the icon's size. */
function describePath(path: SceneNode) {
  const tint = readIconTint(path)
  return {
    type: path.type,
    shape: path.vectorNetwork ? describeShape(path.vectorNetwork) : null,
    fills: describePaints(path.fills, tint.includes('fill')),
    strokes: describePaints(path.strokes, tint.includes('stroke')),
    ends: [path.strokeCap, path.strokeJoin],
    rotation: Math.round(path.rotation * 1000) / 1000,
    opacity: Math.round(path.opacity * 1000) / 1000,
    visible: path.visible
  }
}

/** A short hash (32-bit FNV-1a). Two glyphs that share one by chance would only hide an edit. */
function hash(text: string): string {
  let mixed = 0x811c9dc5
  for (let at = 0; at < text.length; at++)
    mixed = Math.imul(mixed ^ text.charCodeAt(at), 0x01000193)
  return (mixed >>> 0).toString(16).padStart(8, '0')
}

/**
 * Identifies the drawing in an icon's frame. It is the same after the icon is resized or takes
 * another color, and another one after a person edits a path, adds one or removes one. Moving a
 * path or changing how thick it is goes unseen, since resizing does that too.
 */
export function iconGlyph(graph: IconGraph, frame: SceneNode): string {
  return hash(JSON.stringify(graph.getChildren(frame.id).map(describePath)))
}

/** Whether someone edited an icon's drawing. Unknown, and so no, for icons from older documents. */
export function isIconModified(graph: IconGraph, frame: SceneNode): boolean {
  const placed = readIcon(frame)?.glyph
  return placed !== undefined && placed !== iconGlyph(graph, frame)
}
