import { describe, expect, test } from 'bun:test'

import { layOut, placeOf, type Box } from '#core-tests/helpers/laid-out'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { computeAllLayouts, computeLayout } from '#core/layout'

const HUG = { primaryAxisSizing: 'HUG', counterAxisSizing: 'HUG' } as const
const FIXED = { primaryAxisSizing: 'FIXED', counterAxisSizing: 'FIXED' } as const
const PADDING = { paddingTop: 1, paddingRight: 2, paddingBottom: 4, paddingLeft: 8 }

describe('a frame that hugs', () => {
  const contents: Box[] = [
    [30, 70],
    [50, 40]
  ]

  test.each([
    ['along a row', [500, 500, { primaryAxisSizing: 'HUG' }], [86, 500]],
    ['across a row', [500, 500, { counterAxisSizing: 'HUG' }], [500, 70]],
    [
      'along a column',
      [500, 500, { layoutMode: 'VERTICAL', primaryAxisSizing: 'HUG' }],
      [500, 116]
    ],
    ['across a column', [500, 500, { layoutMode: 'VERTICAL', counterAxisSizing: 'HUG' }], [50, 500]]
  ] satisfies [string, Box, number[]][])('takes its contents’ size %s', (_, [w, h, set], size) => {
    expect(layOut([w, h, { ...set, itemSpacing: 6 }], contents).size).toEqual(size)
  })

  test.each([
    ['a layer', [[30, 20]], [40, 25]],
    ['nothing', [], [10, 5]],
    ['only a layer placed by hand', [[90, 90, { layoutPositioning: 'ABSOLUTE' }]], [10, 5]],
    [
      'a hidden layer beside a shown one',
      [
        [90, 90, { visible: false }],
        [30, 20]
      ],
      [40, 25]
    ]
  ] satisfies [string, Box[], number[]][])('adds its padding around %s', (_, boxes, size) => {
    expect(layOut([700, 700, { ...HUG, ...PADDING }], boxes).size).toEqual(size)
  })

  test('takes the size of what is not empty', () => {
    const { size, places } = layOut(
      [9, 9, HUG],
      [
        [0, 0],
        [30, 20]
      ]
    )
    expect(size).toEqual([30, 20])
    expect(places.map(([x]) => x)).toEqual([0, 0])
  })
})

describe('a layer that fills', () => {
  const grow = { layoutGrow: 1 }

  test('takes what the padding, the spacing and the others leave', () => {
    const set = { ...PADDING, itemSpacing: 5 }
    const boxes: Box[] = [
      [35, 10],
      [1, 10, grow]
    ]
    expect(layOut([150, 40, set], boxes).places).toEqual([
      [8, 1, 35, 10],
      [48, 1, 100, 10]
    ])
    const column = layOut([40, 145, { ...set, layoutMode: 'VERTICAL' }], boxes)
    expect(column.places).toEqual([
      [8, 1, 35, 10],
      [8, 16, 1, 125]
    ])
  })

  test('has an equal part, whatever its own width and its contents’', () => {
    const { places } = layOut(
      [240, 40],
      [
        [10, 10, grow],
        [90, 10, grow],
        [200, 10, grow]
      ]
    )
    expect(places.map(([x, , width]) => [x, width])).toEqual([
      [0, 80],
      [80, 80],
      [160, 80]
    ])

    const graph = new SceneGraph()
    const row = graph.createNode('FRAME', graph.getPages()[0].id, {
      ...FIXED,
      layoutMode: 'HORIZONTAL',
      width: 300,
      height: 40,
      itemSpacing: 20
    })
    const cells = [30, 260].map((width) => {
      const set = { ...FIXED, ...grow, layoutMode: 'HORIZONTAL', width, height: 40 } as const
      const cell = graph.createNode('FRAME', row.id, set)
      graph.createNode('RECTANGLE', cell.id, { width, height: 40 })
      return cell
    })
    computeLayout(graph, row.id)
    expect(cells.map(placeOf)).toEqual([
      [0, 0, 140, 40],
      [160, 0, 140, 40]
    ])
  })
})

describe('the smallest and largest size', () => {
  const COLUMN = { layoutMode: 'VERTICAL' } as const

  test.each([
    ['a width that fills', [400, 90, {}], [10, 10, { layoutGrow: 1, maxWidth: 150 }], [150, 10]],
    [
      'a height that fills',
      [90, 400, COLUMN],
      [10, 10, { layoutGrow: 1, maxHeight: 150 }],
      [10, 150]
    ],
    ['a width', [400, 90, {}], [10, 10, { minWidth: 70 }], [70, 10]],
    ['a height', [90, 400, COLUMN], [10, 10, { minHeight: 70 }], [10, 70]],
    ['a width with no room', [90, 90, {}], [200, 10, { minWidth: 150 }], [200, 10]]
  ] satisfies [string, Box, Box, number[]][])('bound %s', (_, frame, box, size) => {
    expect(layOut(frame, [box]).places[0].slice(2)).toEqual(size)
  })
})

describe('frames inside frames', () => {
  /** A row of a frame with two words in it, then a box. */
  function shelf(inner: Partial<SceneNode>) {
    const graph = new SceneGraph()
    const row = graph.createNode('FRAME', graph.getPages()[0].id, {
      ...FIXED,
      layoutMode: 'HORIZONTAL',
      width: 400,
      height: 200,
      itemSpacing: 10
    })
    const box = graph.createNode('RECTANGLE', row.id, { width: 90, height: 40 })
    const frame = graph.createNode('FRAME', row.id, {
      ...FIXED,
      layoutMode: 'HORIZONTAL',
      width: 333,
      height: 100,
      itemSpacing: 3,
      ...inner
    })
    graph.reorderChild(frame.id, row.id, 0)
    for (const width of [40, 60]) graph.createNode('RECTANGLE', frame.id, { width, height: 25 })
    computeAllLayouts(graph)
    return { frame: placeOf(frame), box: placeOf(box) }
  }

  test.each([
    ['a row that hugs', HUG, [0, 0, 103, 25], 113],
    [
      'a column that hugs its length',
      { layoutMode: 'VERTICAL', primaryAxisSizing: 'HUG' },
      [0, 0, 333, 53],
      343
    ],
    ['a frame that fills', { layoutGrow: 1 }, [0, 0, 300, 100], 310],
    ['a frame that fills up to a width', { layoutGrow: 1, maxWidth: 150 }, [0, 0, 150, 100], 160]
  ] satisfies [string, Partial<SceneNode>, number[], number][])(
    '%s is laid out before what follows it',
    (_, inner, place, next) => {
      expect(shelf(inner)).toEqual({ frame: place, box: [next, 0, 90, 40] })
    }
  )

  test('an instance lays its copies out at its own size', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const card = graph.createNode('COMPONENT', page.id, {
      ...FIXED,
      layoutMode: 'VERTICAL',
      width: 100,
      height: 60,
      paddingLeft: 15,
      paddingRight: 5
    })
    graph.createNode('RECTANGLE', card.id, { width: 80, height: 20, layoutAlignSelf: 'STRETCH' })
    const wide = graph.createInstance(card.id, page.id, { width: 240 })
    computeAllLayouts(graph, page.id)
    expect(graph.getChildren(wide?.id ?? '').map(placeOf)).toEqual([[15, 0, 220, 20]])
  })

  test('what fills takes the room of a deleted layer', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const set = { ...FIXED, layoutMode: 'VERTICAL', width: 80, height: 300 } as const
    const column = graph.createNode('FRAME', page.id, set)
    const bar = { width: 80, height: 30 }
    const body = graph.createNode('RECTANGLE', column.id, { ...bar, layoutGrow: 1 })
    const footer = graph.createNode('RECTANGLE', column.id, bar)
    const extra = graph.createNode('RECTANGLE', column.id, bar)
    computeAllLayouts(graph, page.id)
    expect([body.height, footer.y]).toEqual([240, 240])

    graph.deleteNode(extra.id)
    computeAllLayouts(graph, page.id)
    expect([body.height, footer.y, column.height]).toEqual([270, 270, 300])
  })
})
