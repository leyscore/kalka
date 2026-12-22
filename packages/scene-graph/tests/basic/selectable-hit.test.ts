import { describe, expect, test } from 'bun:test'

import type { Fill, SceneNode } from '@kalka/scene-graph'

import { at, box, component, frame, group, section, type Sketch, stage } from '../helpers/stage'

// What is expected here is what Figma's desktop app, version 126, does with these layers under a
// real pointer.

const WHITE: Fill[] = [
  { type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }
]

/** Fills the layers that say nothing of their fills. */
function filled(sketch: Sketch): Sketch {
  return {
    ...sketch,
    fields: { fills: WHITE, ...sketch.fields },
    layers: sketch.layers.map(filled)
  }
}

type Click = readonly [x: number, y: number]

function board(...sketches: Sketch[]) {
  const s = stage(...sketches.map(filled))
  const { graph, page, id } = s
  return {
    graph,
    page,
    id,
    /** The layer that a click selects while these are selected. */
    click: ([x, y]: Click, ...selected: string[]) =>
      graph.hitTestSelectable({ x, y }, new Set(selected.map(id)), { scopeId: page })?.name ?? null,
    lock: (name: string) => graph.updateNode(id(name), { locked: true })
  }
}

const auto = (layoutMode: SceneNode['layoutMode'], place: Partial<SceneNode>) => ({
  ...place,
  layoutMode
})

/** Frames of each kind, in a row on the page, and a section under them. */
const BOARD = [
  frame(
    'Top',
    at(0, 0, 500),
    frame(
      'Nested',
      at(50, 50, 300),
      box('Leaf', at(50, 50, 60)),
      frame('Deeper', at(150, 150, 120), box('Deep leaf', at(20, 20, 40)))
    ),
    box('Direct', at(400, 400, 60)),
    group(
      'Group',
      { ...at(400, 50, 80, 110), fills: [] },
      box('Upper', at(0, 0, 40)),
      box('Lower', at(40, 70, 40))
    )
  ),
  frame('Empty', at(600, 0)),
  component('Component', at(800, 0, 200), box('In component', at(20, 20, 60))),
  frame(
    'Card',
    auto('VERTICAL', at(1100, 0, 300, 400)),
    box('Title', at(20, 20, 260, 40)),
    frame('Body', at(20, 80, 260, 200), box('In body', at(20, 20, 60)))
  ),
  frame('Grid', { ...auto('GRID', at(1500, 0, 200)), fills: [] }, box('Cell', at(10, 10, 60))),
  section(
    'Section',
    at(0, 600, 500, 300),
    frame('In section', at(50, 50, 200), box('Section leaf', at(20, 20, 60))),
    frame('Row in section', auto('HORIZONTAL', at(300, 20, 150)), box('In row', at(20, 20, 40)))
  )
]

/** Points of the board by what is there. */
const ON = {
  leaf: [130, 130],
  deeper: [310, 310],
  deepLeaf: [230, 230],
  nestedOnly: [330, 100],
  direct: [430, 430],
  upper: [420, 70],
  lower: [460, 140],
  topOnly: [20, 450],
  empty: [650, 50],
  component: [850, 50],
  cardOnly: [1120, 350],
  cardEdge: [1110, 70],
  title: [1150, 30],
  body: [1130, 110],
  gridOnly: [1550, 150],
  sectionOnly: [450, 850],
  inSectionOnly: [200, 700],
  sectionLeaf: [100, 700],
  rowOnly: [420, 750],
  inRow: [330, 650]
} as const satisfies Record<string, Click>

describe('a click', () => {
  const { click } = board(...BOARD)

  test.each([
    [
      'the layer right inside a frame of the page, whatever it falls on in that layer',
      {
        leaf: 'Nested',
        deepLeaf: 'Nested',
        direct: 'Direct',
        upper: 'Group'
      }
    ],
    [
      'nothing between the layers of a frame of the page or of a section',
      {
        topOnly: null,
        sectionOnly: null,
        inSectionOnly: null
      }
    ],
    [
      'a frame of the page that is empty, or a component',
      {
        empty: 'Empty',
        component: 'Component'
      }
    ],
    [
      'a frame with auto layout between its layers, on the page and in a section',
      {
        cardOnly: 'Card',
        cardEdge: 'Card',
        gridOnly: 'Grid',
        title: 'Title',
        body: 'Body',
        rowOnly: 'Row in section',
        inRow: 'In row'
      }
    ],
    [
      'the layers of a frame in a section, as if the frame was on the page',
      {
        sectionLeaf: 'Section leaf'
      }
    ]
  ] as const)('selects %s', (_, expected) => {
    const points = Object.keys(expected) as (keyof typeof ON)[]
    expect(Object.fromEntries(points.map((point) => [point, click(ON[point])]))).toEqual(expected)
  })

  test('goes one level deeper in what is selected, except in a group', () => {
    expect(click(ON.deepLeaf, 'Nested')).toBe('Deeper')
    expect(click(ON.deepLeaf, 'Deeper')).toBe('Deep leaf')
    expect(click(ON.deeper, 'Deeper')).toBe('Deeper')
    expect(click(ON.upper, 'Group')).toBe('Group')
    expect(click(ON.title, 'Card')).toBe('Title')
    expect(click(ON.cardEdge, 'Card')).toBe('Card')
  })

  test('selects layers beside the selected one, and those around them', () => {
    expect(click(ON.deepLeaf, 'Leaf')).toBe('Deeper')
    expect(click(ON.leaf, 'Deep leaf')).toBe('Leaf')
    expect(click(ON.lower, 'Upper')).toBe('Lower')
    expect(click(ON.cardOnly, 'Title')).toBe('Card')
    // What the selection opened is itself selected between its layers.
    expect(click(ON.nestedOnly, 'Leaf')).toBe('Nested')
    expect(click(ON.topOnly, 'Nested')).toBeNull()
  })
})

test('a marquee starts between the layers of a frame, unless auto layout has it move instead', () => {
  const { graph, page, id } = board(...BOARD)
  const startsIn = ([x, y]: Click) => graph.hitTestOpenContainer({ x, y }, page)?.name ?? null
  expect([ON.topOnly, ON.inSectionOnly].map(startsIn)).toEqual(['Top', 'In section'])
  expect([ON.leaf, ON.cardOnly, ON.rowOnly].map(startsIn)).toEqual([null, null, null])

  expect(graph.isOpenContainer(id('Top'))).toBe(true)
  expect(graph.isOpenContainer(id('Empty'))).toBe(false)
})

test('a click goes through locked layers, with all in them, to what is under', () => {
  const { graph, page, click, lock } = board(...BOARD)
  for (const name of ['Direct', 'Nested', 'Empty']) lock(name)
  expect([ON.direct, ON.leaf, ON.empty].map((point) => click(point))).toEqual([null, null, null])
  expect(click(ON.deepLeaf, 'Nested')).toBeNull()

  const [x, y] = ON.leaf
  expect(graph.hitTestOpenContainer({ x, y }, page)?.name).toBe('Top')
  expect(graph.hitTestDeep({ x, y }, { scopeId: page })?.name).toBe('Nested')
  expect(graph.hitTestDeep({ x, y }, { scopeId: page, skipLocked: true })?.name).toBe('Top')
})

describe('frames without a fill', () => {
  const clear = (name: string, place: Partial<SceneNode>, ...layers: Sketch[]) =>
    frame(name, { ...place, fills: [] }, ...layers)
  const card = (name: string, x: number, layoutMode: SceneNode['layoutMode']) =>
    frame(
      name,
      auto(layoutMode, at(x, 0, 320, 360)),
      clear(`${name} row`, auto('HORIZONTAL', at(24, 24, 272, 100)), box('Chip', at(30, 30, 40))),
      clear(`${name} box`, at(24, 148, 272, 100), box('Dot', at(30, 30, 40)))
    )
  const { graph, click } = board(
    card('Stack', 0, 'VERTICAL'),
    card('Plain', 400, 'NONE'),
    clear('On page', at(800, 0)),
    section(
      'Section',
      at(0, 600, 500, 400),
      clear('Board', at(50, 50, 300), box('On board', at(20, 20, 60))),
      clear('In section', at(380, 50))
    )
  )

  test.each(['Stack', 'Plain'])('are selected inside a frame of the page (%s)', (name) => {
    const x = name === 'Stack' ? 224 : 624
    expect(click([x, 74])).toBe(`${name} row`)
    expect(click([x, 198])).toBe(`${name} box`)
    // A click that goes deep sees only what is drawn there.
    for (const y of [74, 198]) expect(graph.hitTestDeep({ x, y })?.name).toBe(name)
  })

  test('are selected on the page or in a section only when they are empty', () => {
    expect(click([850, 50])).toBe('On page')
    expect(click([430, 700])).toBe('In section')
    expect(click([250, 900])).toBeNull()
  })
})

// Figma takes a click up to 3.5 pixels of the screen outside a shape, whatever its size.
describe('a click just outside', () => {
  const near = (s: ReturnType<typeof board>, x: number, y: number, pad = 3.5) =>
    s.graph.hitTestSelectable({ x, y }, new Set(), { scopeId: s.page, pad })?.name ?? null

  test.each([0.5, 1, 4])('a small or thin shape selects it, at a zoom of %d', (zoom) => {
    const s = board(box('Dot', at(100, 100, 6)), box('Line', at(100, 200, 100, 1)))
    const reached = [3.4, 3.6].map((pixels) => pixels / zoom)
    expect(reached.map((far) => near(s, 106 + far, 103, 3.5 / zoom))).toEqual(['Dot', null])
    expect(reached.map((far) => near(s, 150, 201 + far, 3.5 / zoom))).toEqual(['Line', null])
  })

  test('a shape at the edge of its group selects the group', () => {
    const s = board(group('Group', { ...at(100, 100, 50), fills: [] }, box('Box', at(0, 0, 50))))
    expect(near(s, 152, 120)).toBe('Group')
    expect(near(s, 155, 120)).toBeNull()
    expect(s.graph.hitTestDeep({ x: 152, y: 120 }, { scopeId: s.page, pad: 3.5 })?.name).toBe('Box')
  })

  test('a frame selects nothing, for a marquee to start there', () => {
    expect(near(board(frame('Empty', at(0, 0))), 102, 50)).toBeNull()
  })
})
