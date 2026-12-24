import { describe, expect, test } from 'bun:test'

import { SPATIAL_RECORD, SpatialIndex, setEngineEnabled } from '../src'

function sorted(found: Uint32Array): number[] {
  return Array.from(found).sort((a, b) => a - b)
}

function index(): SpatialIndex {
  const created = SpatialIndex.create()
  if (!created) throw new Error('The engine did not load')
  return created
}

describe('SpatialIndex', () => {
  test('finds the boxes under a point and inside an area', () => {
    const tree = index()
    tree.load(new Float64Array([0, 0, 0, 100, 100, 1, 10, 10, 20, 20, 2, 500, 500, 600, 600]))
    expect(sorted(tree.query(15, 15, 15, 15))).toEqual([0, 1])
    expect(sorted(tree.query(600, 600, 600, 600))).toEqual([2])
    expect(sorted(tree.query(99, 99, 501, 501))).toEqual([0, 2])
    expect(sorted(tree.query(300, 300, 300, 300))).toEqual([])
    tree.dispose()
  })

  test('moves and removes slots by number', () => {
    const tree = index()
    tree.load(new Float64Array([0, 0, 0, 10, 10, 1, 20, 20, 30, 30]))
    tree.update(new Float64Array([0, 100, 100, 110, 110, 1, Number.NaN, 0, 0, 0]))
    expect(sorted(tree.query(5, 5, 5, 5))).toEqual([])
    expect(sorted(tree.query(25, 25, 25, 25))).toEqual([])
    expect(sorted(tree.query(105, 105, 105, 105))).toEqual([0])
    tree.dispose()
  })

  test('keeps indexes apart and reuses a freed one', () => {
    const first = index()
    const second = index()
    first.load(new Float64Array([3, 0, 0, 1, 1]))
    second.load(new Float64Array([4, 0, 0, 1, 1]))
    expect(sorted(first.query(0, 0, 1, 1))).toEqual([3])
    expect(sorted(second.query(0, 0, 1, 1))).toEqual([4])
    first.dispose()
    const third = index()
    expect(sorted(third.query(0, 0, 1, 1))).toEqual([])
    expect(sorted(second.query(0, 0, 1, 1))).toEqual([4])
    second.dispose()
    third.dispose()
  })

  test('throws on a batch that is not whole records', () => {
    const tree = index()
    expect(() => tree.load(new Float64Array(SPATIAL_RECORD + 1))).toThrow(/multiple of 5/)
    tree.dispose()
  })

  test('is not created while the engine is off', () => {
    setEngineEnabled(false)
    try {
      expect(SpatialIndex.create()).toBeUndefined()
    } finally {
      setEngineEnabled(true)
    }
  })
})
