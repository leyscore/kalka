import type { NodeChange } from '@kalka/kiwi/fig/codec'
import type { Vector } from '@kalka/scene-graph'

import type { InstanceOccurrence } from './occurrence/types'
import { uniformScaleOf } from './types'

/** Where a layer starts on one axis, and how long it is. */
type Span = [start: number, length: number]

/** The span of a layer once what holds it went from one length to another. */
function constrain([start, length]: Span, from: number, to: number, constraint = 'MIN'): Span {
  const grown = to - from
  switch (constraint) {
    case 'STRETCH':
      return [start, Math.max(0, length + grown)]
    case 'CENTER':
      return [start + grown / 2, length]
    case 'MAX':
      return [start + grown, length]
    case 'SCALE':
      return from > 0 ? [start * (to / from), length * (to / from)] : [start, length]
    default:
      return [start, length]
  }
}

function resizeContent(holder: InstanceOccurrence, from: Vector, to: Vector): void {
  if (from.x === to.x && from.y === to.y) return
  const { stackMode = 'NONE' } = holder.properties
  for (const layer of holder.children) {
    const { properties } = layer
    const { size, stackPositioning, horizontalConstraint, verticalConstraint } = properties
    // Auto layout places the rest, once everything is read.
    const isFree = stackMode === 'NONE' || stackPositioning === 'ABSOLUTE'
    if (!size || !isFree) continue
    const transform = properties.transform ?? { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
    const [m02, x] = constrain([transform.m02, size.x], from.x, to.x, horizontalConstraint)
    const [m12, y] = constrain([transform.m12, size.y], from.y, to.y, verticalConstraint)
    const resized = { x, y }
    resizeContent(layer, size, resized)
    Object.assign(properties, { size: resized, transform: { ...transform, m02, m12 } })
  }
}

/** Moves and resizes an instance's layers for its own size, which may not be its component's. */
export function applyPlacedConstraints(
  instance: InstanceOccurrence,
  component: InstanceOccurrence | null,
  record: NodeChange
): void {
  const original = component?.properties.size
  if (!original || !record.size) return
  const scale = uniformScaleOf(record)
  resizeContent(instance, { x: original.x * scale, y: original.y * scale }, record.size)
}
