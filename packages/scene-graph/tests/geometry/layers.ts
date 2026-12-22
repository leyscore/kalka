import type { VisualBoundsNode } from '#scene-graph/geometry'
import type { Vector } from '#scene-graph/primitives'
import type { Effect, Stroke } from '#scene-graph/types'

const BLACK = { r: 0, g: 0, b: 0, a: 1 }

export function box(id: string, overrides: Partial<VisualBoundsNode> = {}): VisualBoundsNode {
  return { id, type: 'FRAME', visible: true, width: 100, height: 50, ...overrides }
}

export function stroke(align: Stroke['align'], weight: number, visible = true): Stroke {
  return { type: 'SOLID', color: BLACK, opacity: 1, visible, align, weight }
}

export function effect(type: Effect['type'], radius: number, offset: Vector): Effect {
  return { type, color: BLACK, visible: true, radius, spread: 0, offset }
}

/** A path blob of the given commands, each a code with its coordinates. */
export function pathBlob(...commands: Array<[code: number, ...coordinates: number[]]>): {
  commandsBlob: Uint8Array
} {
  const bytes = commands.flatMap(([code, ...coordinates]) => [
    code,
    ...new Uint8Array(new Float32Array(coordinates).buffer)
  ])
  return { commandsBlob: new Uint8Array(bytes) }
}
