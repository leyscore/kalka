import { describe, expect, test } from 'bun:test'

import { compareCaptures, countCategories } from '#visual/document/compare'
import type { CapturedNode } from '#visual/document/node'

const node = (path: number[], changes: Partial<CapturedNode> = {}): CapturedNode => ({
  path,
  type: 'RECTANGLE',
  name: 'Node',
  visible: true,
  x: 0,
  y: 0,
  width: 10,
  height: 10,
  text: null,
  main: null,
  fills: [],
  strokes: [],
  ...changes
})

/** A page with a layer inside a hidden one. */
const tree = (page: Partial<CapturedNode> = {}, inside: Partial<CapturedNode> = {}) => [
  node([], page),
  node([0], { visible: false }),
  node([0, 0], inside)
]
const categories = (expected: CapturedNode[], actual: CapturedNode[]) =>
  compareCaptures(expected, actual).map(({ category, field }) => `${category} ${field}`)

describe('comparing captures', () => {
  test('tells what nobody sees from what shows', () => {
    const fills = ['SOLID 255,255,255 50%']
    expect(categories(tree(), tree({ fills }, { fills }))).toEqual([
      'visible-paint fills',
      'hidden-paint fills'
    ])
    expect(categories(tree(), tree({ x: 1 }, { width: 20 }))).toEqual([
      'visible-geometry x',
      'hidden-geometry width'
    ])
  })

  test('reports layers only one side has', () => {
    const extra = node([1])
    expect(compareCaptures(tree(), [...tree(), extra])).toEqual([
      { path: [1], category: 'structure', field: 'node', expected: null, actual: extra }
    ])
    expect(categories([...tree(), extra], tree())).toEqual(['structure node'])
  })

  test('a rounded rectangle is a rectangle, but not a layer of that name', () => {
    expect(categories([node([])], [node([], { type: 'ROUNDED_RECTANGLE' })])).toEqual([])
    expect(
      categories([node([], { name: 'RECTANGLE' })], [node([], { name: 'ROUNDED_RECTANGLE' })])
    ).toEqual(['semantic name'])
  })

  test('a layer hidden on one side only counts as visible', () => {
    expect(categories([node([])], [node([], { visible: false, width: 11 })])).toEqual([
      'semantic visible',
      'visible-geometry width'
    ])
  })

  test('allows a rounding gap, and no gap that is not a number', () => {
    expect(categories([node([])], [node([], { x: 0.009 })])).toEqual([])
    expect(categories([node([], { x: Number.NaN })], [node([], { x: Number.NaN })])).toEqual([
      'visible-geometry x'
    ])
  })

  test('refuses two layers at one address', () => {
    expect(() => compareCaptures([node([]), node([])], [])).toThrow('Duplicate occurrence path')
  })

  test('counts differences by category', () => {
    expect(countCategories(compareCaptures(tree(), tree({ x: 1, y: 1 }, { x: 1 })))).toEqual({
      'visible-geometry': 2,
      'hidden-geometry': 1
    })
  })
})
