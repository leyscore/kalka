import { describe, expect, test } from 'bun:test'

import { drawn } from '#core-tests/helpers/drawn'
import { placeOf } from '#core-tests/helpers/laid-out'

import { Frame, Rectangle, sceneNodeToJSX } from '@kalka/design-jsx'
import type { GridTrack } from '@kalka/scene-graph'

import { computeAllLayouts } from '#core/layout'

const share = (value: number): GridTrack => ({ sizing: 'FR', value })
const pixels = (value: number): GridTrack => ({ sizing: 'FIXED', value })
const cells = (count: number, size = 'w={20} h={30}') => `<Rectangle ${size} />`.repeat(count)

describe('the tracks of a grid', () => {
  test.each([
    ['1fr 1fr', [share(1), share(1)]],
    ['80 1fr 3fr', [pixels(80), share(1), share(3)]],
    [4, [share(1), share(1), share(1), share(1)]]
  ])('%p', async (tracks, expected) => {
    const grid = await drawn(Frame({ w: 400, h: 200, grid: true, columns: tracks }))
    expect(grid.layer).toMatchObject({ layoutMode: 'GRID', gridTemplateColumns: expected })
    if (typeof tracks === 'number') return
    const rows = await drawn(Frame({ w: 400, h: 200, grid: true, columns: 1, rows: tracks }))
    expect(rows.layer.gridTemplateRows).toEqual(expected)
  })

  test.each([
    ['gap={14}', 14, 14],
    ['columnGap={6} rowGap={22}', 6, 22]
  ])('are apart by %s', async (props, gridColumnGap, gridRowGap) => {
    const { layer } = await drawn(`<Frame grid columns="1fr 1fr" ${props} />`)
    expect(layer).toMatchObject({ gridColumnGap, gridRowGap })
  })

  test('stay a grid with a padding, which alone would make a column', async () => {
    const { layer } = await drawn('<Frame w={300} grid columns="1fr 1fr" p={18} />')
    expect(layer).toMatchObject({
      layoutMode: 'GRID',
      paddingTop: 18,
      paddingRight: 18,
      paddingBottom: 18,
      paddingLeft: 18
    })
  })
})

describe('the cells of a grid', () => {
  test('hold one layer each, row after row', async () => {
    const { children } = await drawn(
      `<Frame w={190} h={110} grid columns="1fr 1fr" rows="1fr 1fr" gap={10}>${cells(4)}</Frame>`
    )
    expect(children.map(placeOf)).toEqual([
      [0, 0, 20, 30],
      [100, 0, 20, 30],
      [0, 60, 20, 30],
      [100, 60, 20, 30]
    ])
  })

  test('make a grid without rows as tall as they are', async () => {
    const { layer } = await drawn(
      `<Frame w={190} grid columns="1fr 1fr" gap={10}>${cells(2, 'h={70}')}${cells(2, 'h={45}')}</Frame>`
    )
    expect([layer.gridTemplateRows, layer.height]).toEqual([[], 125])
  })

  test.each([
    ['colStart={3} rowStart={2}', { column: 3, row: 2, columnSpan: 1, rowSpan: 1 }],
    [
      'colStart={2} colSpan={2} rowStart={1} rowSpan={2}',
      { column: 2, row: 1, columnSpan: 2, rowSpan: 2 }
    ]
  ])('are chosen with %s', async (props, gridPosition) => {
    const { children } = await drawn(
      `<Frame w={300} h={80} grid columns={3} rows="1fr 1fr">${cells(1, props)}</Frame>`
    )
    expect(children[0].gridPosition).toEqual(gridPosition)
  })

  // A hugging card keeps its content width in a grid cell, as in live Figma; w="fill" fills it.
  // The CSS the layers project leaves a hugging grid child stretched across its cell.
  test.failing('are filled only by the cards that ask to', async () => {
    const card = (fill: string) =>
      `<Frame flex="col" p={6} gap={2} ${fill}><Rectangle w={30} h={40} /></Frame>`
    const { graph, children } = await drawn(
      `<Frame w={300} grid columns="1fr 1fr">${card('')}${card('w="fill"')}</Frame>`
    )
    computeAllLayouts(graph)
    expect(children.map(placeOf)).toEqual([
      [0, 0, 42, 52],
      [150, 0, 150, 52]
    ])
  })
})

describe('a grid that fills its parent', () => {
  const grid = (props: string) =>
    `<Frame name="Grid" grid columns="1fr 1fr" gap={8} ${props}>${cells(2)}</Frame>`

  test.each([
    [
      'the width of a column',
      `<Frame flex="col" w={330} p={15}>${grid('w="fill"')}</Frame>`,
      'width',
      300
    ],
    [
      'the rest of a row',
      `<Frame flex="row" w={330} p={15} gap={5}>${cells(1)}${grid('grow={1}')}</Frame>`,
      'width',
      275
    ],
    [
      'the rest of a column',
      `<Frame flex="col" w={330} h={400} p={15}>${cells(1)}${grid('h="fill"')}</Frame>`,
      'height',
      340
    ],
    [
      'a column in a column',
      `<Frame flex="col" w={330}><Frame flex="col" w="fill" p={40}>${grid('w="fill"')}</Frame></Frame>`,
      'width',
      250
    ]
  ] as const)('takes %s', async (_, code, side, length) => {
    const { graph } = await drawn(code)
    computeAllLayouts(graph)
    const found = graph.nodesOfType('FRAME').find(({ name }) => name === 'Grid')
    expect(found).toMatchObject({ layoutMode: 'GRID', [side]: length })
  })
})

test('where a layer sits in its cell, and how the grid stacks, is written back', async () => {
  const { graph, layer, children } = await drawn(
    Frame({
      w: 200,
      h: 90,
      grid: true,
      columns: 2,
      reverseZIndex: true,
      strokesInLayout: true,
      children: Rectangle({ w: 20, h: 20, justifySelf: 'center', alignSelf: 'end' })
    })
  )
  expect(layer).toMatchObject({ itemReverseZIndex: true, strokesIncludedInLayout: true })
  expect(children[0]).toMatchObject({ gridChildHorizontalAlign: 'CENTER', layoutAlignSelf: 'MAX' })
  const code = sceneNodeToJSX(layer.id, graph)
  for (const prop of [
    'reverseZIndex',
    'strokesInLayout',
    'justifySelf="center"',
    'alignSelf="end"'
  ])
    expect(code).toContain(` ${prop}`)
})
