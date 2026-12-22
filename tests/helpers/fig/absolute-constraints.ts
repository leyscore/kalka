import type { NodeChange } from '@kalka/kiwi/fig/codec'

const guid = (localID: number) => ({ sessionID: 1, localID })
const grey = { r: 217 / 255, g: 217 / 255, b: 217 / 255, a: 1 }

/** A record of a .fig file: its number, its type and the number of what it is in. */
const record = (id: number, type: string, parent: number, rest: NodeChange = {}): NodeChange => ({
  guid: guid(id),
  type,
  // Each layer comes after the ones made before it.
  parentIndex: { guid: guid(parent), position: String.fromCodePoint(0x21 + id) },
  ...rest
})

/**
 * A 100 × 80 component whose only layer keeps 10 from its right edge and stretches down, and an
 * instance of it that is 200 × 120.
 */
export const absoluteConstraintRecords = (): NodeChange[] => [
  { guid: guid(0), type: 'DOCUMENT' },
  record(1, 'CANVAS', 0),
  record(2, 'SYMBOL', 1, { size: { x: 100, y: 80 }, stackMode: 'HORIZONTAL' }),
  record(3, 'RECTANGLE', 2, {
    size: { x: 10, y: 60 },
    transform: { m00: 1, m01: 0, m02: 80, m10: 0, m11: 1, m12: 10 },
    horizontalConstraint: 'MAX',
    verticalConstraint: 'STRETCH',
    stackPositioning: 'ABSOLUTE',
    fillPaints: [{ type: 'SOLID', color: grey, opacity: 1, visible: true }]
  }),
  record(4, 'INSTANCE', 1, { size: { x: 200, y: 120 }, symbolData: { symbolID: guid(2) } })
]
