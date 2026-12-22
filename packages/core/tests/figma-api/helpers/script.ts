import { expectDefined } from '#core-tests/helpers/assert'

import { FigmaAPI, type FigmaNodeProxy } from '@kalka/core/figma-api'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'

const CREATE = {
  COMPONENT: 'createComponent',
  ELLIPSE: 'createEllipse',
  FRAME: 'createFrame',
  LINE: 'createLine',
  POLYGON: 'createPolygon',
  RECTANGLE: 'createRectangle',
  SECTION: 'createSection',
  STAR: 'createStar',
  TEXT: 'createText',
  VECTOR: 'createVector'
} as const

export type Kind = keyof typeof CREATE
type Drawn<K extends Kind> = ReturnType<FigmaAPI[(typeof CREATE)[K]]>

/** Fields a script sets. Their values are untyped, as scripts pass Figma's own shapes. */
export type Look = Partial<Record<keyof FigmaNodeProxy, unknown>> & {
  at?: [x: number, y: number]
  size?: [width: number, height: number]
  inside?: FigmaNodeProxy
}

/** The `figma` object of a new document, with a way to set a layer up in one line. */
export class Script extends FigmaAPI {
  constructor(graph = new SceneGraph()) {
    super(graph)
  }

  /** Creates a layer, puts it `inside` its parent, then sizes, places and styles it. */
  draw<K extends Kind>(kind: K, look: Look = {}): Drawn<K> {
    const { at, size, inside, ...fields } = look
    const layer = this[CREATE[kind]]() as FigmaNodeProxy
    inside?.appendChild(layer)
    if (size) layer.resize(...size)
    if (at) [layer.x, layer.y] = at
    for (const [field, value] of Object.entries(fields)) write(layer, field, value)
    return layer as Drawn<K>
  }

  /** The layer as the document stores it. */
  stored({ id }: { id: string }): SceneNode {
    return expectDefined(this.graph.getNode(id), `stored layer ${id}`)
  }
}

/** Sets a field to a value that the typings may refuse, as a plain JavaScript plugin can. */
export function write(layer: object, field: string, value: unknown): void {
  if (!Reflect.set(layer, field, value)) throw new Error(`${field} cannot be set`)
}

/** A solid paint as Figma's typings have it: a colour without alpha, opacity or visibility. */
export function paint(r: number, g: number, b: number) {
  return { type: 'SOLID', color: { r, g, b } } as const
}

const round = (value: number) => Math.round(value * 1000) / 1000

export const place = ({ x, y }: Vector) => [x, y].map(round)

export const box = ({ x, y, width, height }: Rect) => [x, y, width, height].map(round)

export const rows = (matrix: readonly (readonly number[])[]) => matrix.map((row) => row.map(round))

export const names = (layers: readonly { name: string }[]) => layers.map((layer) => layer.name)

export const ids = (layers: readonly { id: string }[]) => layers.map((layer) => layer.id)
