import { describe, expect, test } from 'bun:test'

import {
  findAllHandles,
  findOppositeHandle,
  mirrorHandle,
  vectorHandleId,
  vectorHandleParts
} from '#core/vector/handles'

import { square } from './networks'

describe('handles of a path', () => {
  test('each has its own number, and back', () => {
    const ids = [0, 1, 2].flatMap((segment) => [
      vectorHandleId(segment, 'tangentStart'),
      vectorHandleId(segment, 'tangentEnd')
    ])
    expect(ids).toEqual([0, 1, 2, 3, 4, 5])
    expect(vectorHandleParts(5)).toEqual({ segmentIndex: 2, tangentField: 'tangentEnd' })
    expect(vectorHandleParts(-1)).toBeNull()
    expect(vectorHandleParts(1.5)).toBeNull()
  })

  test('are found at their point, and across it from a dragged one', () => {
    expect(findAllHandles(square(), 0)).toEqual([
      { segmentIndex: 0, tangentField: 'tangentStart', neighborIndex: 1 },
      { segmentIndex: 3, tangentField: 'tangentEnd', neighborIndex: 3 }
    ])
    expect(findOppositeHandle(square(), 0, 0)).toEqual({
      segmentIndex: 3,
      tangentField: 'tangentEnd'
    })
    const alone = { ...square(), segments: square().segments.slice(0, 1) }
    expect(findOppositeHandle(alone, 0, 0)).toBeNull()
  })

  test('mirror in the way the point asks', () => {
    const handle = { x: 3, y: -4 }
    expect(mirrorHandle(handle, 'NONE')).toBeNull()
    expect(mirrorHandle(handle, 'ANGLE_AND_LENGTH', 10)).toEqual({ x: -3, y: 4 })
    expect(mirrorHandle(handle, 'ANGLE', 10)).toEqual({ x: -6, y: 8 })
    expect(mirrorHandle(handle, 'ANGLE')).toEqual({ x: -3, y: 4 })
    expect(mirrorHandle({ x: 0, y: 0 }, 'ANGLE', 10)).toEqual({ x: 0, y: 0 })
  })
})
