import { paintOf } from '#core-tests/helpers/sketch'

import type { NodeChange } from '@kalka/kiwi/fig/codec'

import { instanceRecord, record } from './records'

/** The grey Figma gives to a new shape. */
const GREY = { r: 217 / 255, g: 217 / 255, b: 217 / 255, a: 1 }

/**
 * A 100 × 80 row, and an instance of it twice as wide and half as high again. Its only layer is
 * out of the row: it keeps 10 px from the right edge and from the top and bottom ones.
 */
export function absoluteConstraintRecords(): NodeChange[] {
  const [document, page, row, pinned, instance] = [0, 1, 2, 3, 4]
  return [
    record(document, 'DOCUMENT'),
    record(page, 'CANVAS', {}, document),
    record(row, 'SYMBOL', { stackMode: 'HORIZONTAL', size: { x: 100, y: 80 } }, page),
    record(
      pinned,
      'RECTANGLE',
      {
        stackPositioning: 'ABSOLUTE',
        horizontalConstraint: 'MAX',
        verticalConstraint: 'STRETCH',
        transform: { m00: 1, m01: 0, m02: 80, m10: 0, m11: 1, m12: 10 },
        size: { x: 10, y: 60 },
        fillPaints: [paintOf(GREY)]
      },
      row
    ),
    { ...instanceRecord(instance, row, {}, page), size: { x: 200, y: 120 } }
  ]
}
