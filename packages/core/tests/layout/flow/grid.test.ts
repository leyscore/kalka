import { describe, expect, test } from 'bun:test'

import { layOut, placeOf, type Box } from '#core-tests/helpers/laid-out'

import { SceneGraph, type GridTrack, type SceneNode } from '@kalka/scene-graph'

import { FigmaAPI } from '#core/figma-api'
import { computeAllLayouts, computeLayout } from '#core/layout'

const share = (value = 1): GridTrack => ({ sizing: 'FR', value })
const pixels = (value: number): GridTrack => ({ sizing: 'FIXED', value })

/** What makes a frame a grid with these tracks and no gaps. */
function grid(
  gridTemplateColumns: GridTrack[],
  gridTemplateRows: GridTrack[],
  set?: Partial<SceneNode>
): Partial<SceneNode> {
  const tracks = { gridTemplateColumns, gridTemplateRows, gridColumnGap: 0, gridRowGap: 0 }
  return { layoutMode: 'GRID', ...tracks, ...set }
}

const DOT: Box = [20, 10]
const corners = (frame: Box, boxes: Box[]) => layOut(frame, boxes).places.map(([x, y]) => [x, y])

describe('the cells of a grid', () => {
  test('fill row after row, and leave their layers the size they are', () => {
    const { places } = layOut(
      [240, 90, grid([share(), share()], [share(), share()])],
      [DOT, DOT, DOT]
    )
    expect(places).toEqual([
      [0, 0, 20, 10],
      [120, 0, 20, 10],
      [0, 45, 20, 10]
    ])
  })

  test.each([
    ['fixed', [pixels(70), pixels(110)], [0, 70]],
    ['fixed beside a share', [pixels(70), share(), share()], [0, 70, 185]],
    ['unequal shares', [share(1), share(4)], [0, 60]]
  ])('are as wide as %s columns say', (_, columns, starts) => {
    const boxes = columns.map(() => DOT)
    expect(corners([300, 50, grid(columns, [share()])], boxes)).toEqual(starts.map((x) => [x, 0]))
  })

  test('are as tall as their rows say', () => {
    const rows = [pixels(35), share(), share(3)]
    expect(corners([50, 235, grid([share()], rows)], [DOT, DOT, DOT])).toEqual([
      [0, 0],
      [0, 35],
      [0, 85]
    ])
  })

  test('are apart by the gaps and inside the padding', () => {
    const set = {
      gridColumnGap: 10,
      gridRowGap: 26,
      paddingTop: 1,
      paddingRight: 2,
      paddingBottom: 3,
      paddingLeft: 8
    }
    const frame: Box = [120, 130, grid([share(), share()], [share(), share()], set)]
    expect(corners(frame, [DOT, DOT, DOT, DOT])).toEqual([
      [8, 1],
      [68, 1],
      [8, 77],
      [68, 77]
    ])
  })
})

describe('a layer in a grid', () => {
  const columns = [share(), share(), share()]

  test('can be given its cell, and more than one', () => {
    const at = (column: number, row: number, columnSpan = 1, rowSpan = 1): Box => [
      20,
      10,
      { gridPosition: { column, row, columnSpan, rowSpan } }
    ]
    const frame: Box = [300, 80, grid(columns, [share(), share()])]
    expect(layOut(frame, [at(3, 2), at(2, 1)]).places).toEqual([
      [200, 40, 20, 10],
      [100, 0, 20, 10]
    ])
    expect(layOut(frame, [at(1, 1, 2, 2), DOT, DOT]).places).toEqual([
      [0, 0, 20, 10],
      [200, 0, 20, 10],
      [200, 40, 20, 10]
    ])
  })

  // As in Figma, growing fills the width of the cell and stretching its height.
  test.each([
    ['nothing', {}, [20, 10]],
    ['growing', { layoutGrow: 1 }, [100, 10]],
    ['stretching', { layoutAlignSelf: 'STRETCH' }, [20, 80]],
    ['both', { layoutGrow: 1, layoutAlignSelf: 'STRETCH' }, [100, 80]]
  ] satisfies [string, Partial<SceneNode>, number[]][])('is sized by %s', (_, set, size) => {
    const { places } = layOut([300, 80, grid(columns, [share()])], [[20, 10, set], DOT])
    expect(places).toEqual([
      [0, 0, ...size],
      [100, 0, 20, 10]
    ])
  })

  test('with its own layout keeps its size too', () => {
    const graph = new SceneGraph()
    const set = grid(columns, [share()], { width: 300, height: 80 })
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, set)
    const card = graph.createNode('FRAME', frame.id, {
      layoutMode: 'VERTICAL',
      primaryAxisSizing: 'FIXED',
      counterAxisSizing: 'FIXED',
      width: 45,
      height: 35
    })
    computeLayout(graph, frame.id)
    expect(placeOf(card)).toEqual([0, 0, 45, 35])
  })

  test('takes no cell when it is placed by hand, and keeps its size when hidden', () => {
    const byHand: Box = [20, 10, { layoutPositioning: 'ABSOLUTE', x: 250, y: 65 }]
    const frame: Box = [300, 80, grid(columns, [share()])]
    expect(corners(frame, [DOT, byHand, DOT])).toEqual([
      [0, 0],
      [250, 65],
      [100, 0]
    ])
    const [hidden] = layOut(frame, [[20, 10, { visible: false }], DOT]).places
    expect(hidden.slice(2)).toEqual([20, 10])
  })
})

test('a hugging column turned into a grid puts its layers in cells', () => {
  const graph = new SceneGraph()
  const column = graph.createNode('FRAME', graph.getPages()[0].id, {
    layoutMode: 'VERTICAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'HUG',
    width: 5,
    height: 5
  })
  const tiles = [1, 2, 3, 4].map(() =>
    graph.createNode('RECTANGLE', column.id, { width: 60, height: 30 })
  )
  computeLayout(graph, column.id)
  expect([column.width, column.height]).toEqual([60, 120])

  const half = [share(), share()]
  graph.updateNode(column.id, {
    ...grid(half, half, { width: 120, height: 60 }),
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED'
  })
  computeLayout(graph, column.id)
  expect([column.width, column.height]).toEqual([120, 60])
  expect(tiles.map(({ x, y }) => [x, y])).toEqual([
    [0, 0],
    [60, 0],
    [0, 30],
    [60, 30]
  ])
})

test('a grid in a column is laid out with it', () => {
  const graph = new SceneGraph()
  const column = graph.createNode('FRAME', graph.getPages()[0].id, {
    layoutMode: 'VERTICAL',
    width: 200,
    height: 500,
    itemSpacing: 15
  })
  const set = grid([share(), share()], [share()], { width: 180, height: 70 })
  const cells = graph.createNode('FRAME', column.id, set)
  const dots = [1, 2].map(() => graph.createNode('RECTANGLE', cells.id, { width: 20, height: 10 }))
  const below = graph.createNode('RECTANGLE', column.id, { width: 20, height: 10 })
  computeAllLayouts(graph)
  expect([...dots.map(({ x }) => x), below.y]).toEqual([0, 90, 85])
})

test('a plugin’s fixed bars keep their height around what fills a column', () => {
  const graph = new SceneGraph()
  const api = new FigmaAPI(graph)
  const phone = api.createFrame()
  phone.layoutMode = 'VERTICAL'
  phone.resize(320, 600)
  api.currentPage.appendChild(phone)
  const heights = [
    ['HORIZONTAL', 40],
    ['NONE', null],
    ['VERTICAL', 90]
  ] as const
  const bars = heights.map(([layoutMode, height]) => {
    const bar = api.createFrame()
    if (layoutMode !== 'NONE') bar.layoutMode = layoutMode
    phone.appendChild(bar)
    bar.layoutSizingHorizontal = 'FILL'
    bar.layoutSizingVertical = height === null ? 'FILL' : 'FIXED'
    if (height !== null) bar.resize(320, height)
    return bar
  })
  computeAllLayouts(graph)
  expect(bars.map(({ width, height }) => [width, height])).toEqual([
    [320, 40],
    [320, 470],
    [320, 90]
  ])
})
