import { describe, expect, test } from 'bun:test'

import { at, box, doAndUndo, frame, stage } from '#core-tests/helpers/stage'

import { getAbsolutePositionFull } from '@kalka/scene-graph/coordinate'

type Aligned = [
  axis: 'horizontal' | 'vertical',
  to: 'min' | 'center' | 'max',
  alone: [number, number],
  together: number[]
]

describe('aligning', () => {
  // A 100 by 80 layer in a 400 by 300 frame; then three layers spanning 10-240 by 20-120.
  const ways: Aligned[] = [
    ['horizontal', 'min', [0, 50], [10, 10, 10]],
    ['horizontal', 'center', [150, 50], [100, 95, 105]],
    ['horizontal', 'max', [300, 50], [190, 180, 200]],
    ['vertical', 'min', [50, 0], [20, 20, 20]],
    ['vertical', 'center', [50, 110], [55, 50, 45]],
    ['vertical', 'max', [50, 220], [90, 80, 70]]
  ]

  test.each(ways)('%s %s: a layer alone in its frame', (axis, to, [x, y]) => {
    const { editor, ids, layer } = stage([
      frame('Card', at(30, 40, 400, 300), box('Photo', at(50, 50, 100, 80)))
    ])
    doAndUndo(
      editor,
      () => [layer('Photo').x, layer('Photo').y],
      () => editor.alignNodes(ids('Photo'), axis, to)
    )
    expect(layer('Photo')).toMatchObject({ x, y })
  })

  test.each(ways)('%s %s: several layers with each other', (axis, to, _alone, places) => {
    const names = ['A', 'B', 'C']
    const { editor, ids, each } = stage([
      box('A', at(10, 20, 50, 30)),
      box('B', at(100, 80, 60, 40)),
      box('C', at(200, 50, 40, 50))
    ])
    const [along, across] = axis === 'horizontal' ? (['x', 'y'] as const) : (['y', 'x'] as const)
    const still = each(across, ...names)
    const moved = doAndUndo(
      editor,
      () => each(along, ...names),
      () => editor.alignNodes(ids(...names), axis, to)
    )
    expect(moved).toEqual(places)
    expect(each(across, ...names)).toEqual(still)
  })

  test('layers of different frames meet on the page', () => {
    const { editor, ids, each } = stage([
      frame('Left', at(100, 0, 300, 300), box('A', at(20, 0))),
      frame('Right', at(500, 0, 300, 300), box('B', at(5, 0)))
    ])
    editor.alignNodes(ids('A', 'B'), 'horizontal', 'min')
    expect(each('x', 'A', 'B')).toEqual([20, -380])
  })
})

describe('distributing', () => {
  test.each([
    ['horizontal', 'x', 'width'],
    ['vertical', 'y', 'height']
  ] as const)('%s: the gaps become equal between the outermost layers', (axis, start, size) => {
    const long = (name: string, from: number, length: number) =>
      box(name, { ...at(0, 0), [start]: from, [size]: length })
    // Drawn and asked for out of order: where they are decides.
    const { editor, ids, each } = stage([
      long('Last', 130, 30),
      long('First', 0, 10),
      long('Middle', 80, 20)
    ])
    const places = doAndUndo(
      editor,
      () => each(start, 'First', 'Middle', 'Last'),
      () => editor.distributeNodes(ids('Last', 'First', 'Middle'), axis)
    )
    expect(places).toEqual([0, 60, 130])
  })

  test('inside a turned frame, the gaps are equal as seen on the page', () => {
    const names = ['A', 'B', 'C']
    const { editor, ids, layer } = stage([
      frame(
        'Turned',
        { ...at(200, 100, 200, 200), rotation: 90 },
        box('A', at(0, 0, 10, 10)),
        box('B', at(0, 80, 10, 20)),
        box('C', at(0, 130, 10, 30))
      )
    ])
    const seen = () => names.map((name) => getAbsolutePositionFull(layer(name), editor.graph))
    const before = seen()
    editor.distributeNodes(ids(...names), 'horizontal')
    const after = seen()
    after.forEach(({ boundY }, i) => expect(boundY).toBeCloseTo(before[i].boundY))

    const [left, middle, right] = after.toSorted((a, b) => a.boundX - b.boundX)
    const gap = middle.boundX - left.boundX - left.width
    expect(right.boundX - middle.boundX - middle.width).toBeCloseTo(gap)
  })

  test('takes three layers that auto layout does not place', () => {
    const names = ['A', 'B', 'C']
    const { editor, ids } = stage([
      frame('Row', { layoutMode: 'HORIZONTAL' }, ...names.map((name) => box(name)))
    ])
    expect(editor.canDistributeNodes(ids(...names))).toBe(false)
    editor.distributeNodes(ids(...names), 'horizontal')
    expect(editor.undo.canUndo).toBe(false)

    for (const id of ids(...names)) editor.graph.updateNode(id, { layoutPositioning: 'ABSOLUTE' })
    expect(editor.canDistributeNodes(ids(...names))).toBe(true)
    expect(editor.canDistributeNodes(ids('A', 'B'))).toBe(false)
  })
})

describe('turning in place', () => {
  test.each([
    ['horizontal', [true, false]],
    ['vertical', [false, true]]
  ] as const)('flipping %s mirrors every layer, and again puts it back', (axis, flipped) => {
    const { editor, ids, layer } = stage([box('A', at(5, 6)), box('B')])
    const flips = () => ['A', 'B'].map((name) => [layer(name).flipX, layer(name).flipY])
    const flip = () => editor.flipNodes(ids('A', 'B', 'A'), axis)
    expect(doAndUndo(editor, flips, flip)).toEqual([[...flipped], [...flipped]])
    flip()
    expect(flips().flat()).not.toContain(true)
    expect(layer('A')).toMatchObject(at(5, 6))
  })

  test.each([
    [0, 90, 90],
    [350, 20, 10],
    [10, -30, 340],
    [0, -720, 0]
  ])('from %p°, turning by %p° ends at %p°', (rotation, by, end) => {
    const { editor, ids, layer } = stage([box('A', { rotation })])
    editor.rotateNodes(ids('A'), by)
    expect(layer('A').rotation).toBe(end)
    editor.undoAction()
    expect(layer('A').rotation).toBe(rotation)
  })
})
