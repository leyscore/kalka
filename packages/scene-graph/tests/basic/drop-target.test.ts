import { describe, expect, test } from 'bun:test'

import { at, box, component, frame, group, type Sketch, stage, variants } from '../helpers/stage'

// What is expected here is what Figma's desktop app, version 126, does with these layers under a
// real pointer.

type Point = readonly [x: number, y: number]

/** What a layer dropped at each point goes into, by name. */
function targets(sketches: Sketch[], points: Point[], dragged: string[] = []) {
  const { graph, page, id } = stage(...sketches)
  const moved = new Set(dragged.map(id))
  return points.map(
    ([x, y]) =>
      graph.hitTestDropTarget({ x, y }, { scopeId: page, excludeIds: moved })?.name ?? null
  )
}

const SIZE = at(0, 0, 200)

const cases: [title: string, Sketch[], [Point, string | null][]][] = [
  [
    'goes into the frame under the pointer, up to its edge',
    [frame('Frame', SIZE)],
    [
      [[190, 100], 'Frame'],
      [[205, 150], null]
    ]
  ],
  [
    'goes into the frame on top of the others',
    [frame('Below', SIZE), frame('Above', at(100, 100, 200))],
    [[[150, 150], 'Above']]
  ],
  [
    'goes into the innermost frame',
    [frame('Outer', at(0, 0, 400), frame('Inner', at(50, 50)))],
    [
      [[100, 100], 'Inner'],
      [[300, 300], 'Outer']
    ]
  ],
  [
    'goes into a component, but not a group, a boolean operation or a component set',
    [
      component('Component', SIZE),
      group('Group', at(300, 0)),
      { ...group('Union', at(500, 0)), type: 'BOOLEAN_OPERATION' },
      variants('Set', at(700, 0))
    ],
    [
      [[100, 100], 'Component'],
      [[350, 50], null],
      [[550, 50], null],
      [[750, 50], null]
    ]
  ],
  [
    'goes into the frames that a group or a component set holds',
    [
      group('Group', SIZE, frame('Framed', at(0, 0))),
      variants('Set', at(300, 0, 200), component('Variant', at(0, 0)))
    ],
    [
      [[50, 50], 'Framed'],
      [[350, 50], 'Variant']
    ]
  ],
  [
    'stays out of what is locked, with all inside, or hidden',
    [
      frame('Locked', { ...SIZE, locked: true }, frame('In it', at(0, 0))),
      frame('Hidden', { ...at(300, 0), visible: false })
    ],
    [
      [[50, 50], null],
      [[350, 50], null]
    ]
  ],
  [
    'needs to be over a turned frame itself, not over the box around it',
    [frame('Diamond', { ...SIZE, rotation: 45 })],
    [
      [[100, 100], 'Diamond'],
      [[5, 5], null]
    ]
  ],
  [
    'reaches the part of a frame outside its parent, unless the parent hides it',
    [
      frame('Shows', { ...SIZE, clipsContent: false }, frame('Seen', at(150, 50, 200, 100))),
      frame(
        'Clips',
        { ...at(0, 400, 200), clipsContent: true },
        frame('Cut', at(150, 50, 200, 100))
      )
    ],
    [
      [[300, 100], 'Seen'],
      [[300, 500], null]
    ]
  ],
  [
    'goes under a shape that covers the frame',
    [frame('Frame', SIZE), box('Cover', SIZE)],
    [[[100, 100], 'Frame']]
  ]
]

describe('a dropped layer', () => {
  test.each(cases)('%s', (_, sketches, expected) => {
    const points = expected.map(([point]) => point)
    expect(targets(sketches, points)).toEqual(expected.map(([, target]) => target))
  })

  test('does not go into itself', () => {
    expect(targets([frame('Dragged', SIZE)], [[100, 100]], ['Dragged'])).toEqual([null])
  })

  test('goes back to its own component set if it is a variant, and to no other set', () => {
    const { graph, page, id } = stage(
      variants(
        'Set',
        at(0, 0, 300, 200),
        component('Dragged', at(0, 0, 60)),
        component('Other', at(100, 0))
      )
    )
    const drop = (x: number, y: number, set?: string) =>
      graph.hitTestDropTarget(
        { x, y },
        {
          scopeId: page,
          excludeIds: new Set([id('Dragged')]),
          ...(set === undefined ? undefined : { componentSetIds: new Set([set]) })
        }
      )?.name ?? null
    expect([drop(150, 50, id('Set')), drop(250, 150, id('Set'))]).toEqual(['Set', 'Set'])
    expect(drop(150, 50, page)).toBeNull()
    expect(drop(150, 50)).toBe('Other')
  })
})

test('a point is in a turned layer only if it is in the shape itself', () => {
  const { graph, id } = stage(frame('Diamond', { ...SIZE, rotation: 45 }))
  expect(graph.isPointInNode(id('Diamond'), { x: 100, y: 100 })).toBe(true)
  expect(graph.isPointInNode(id('Diamond'), { x: 5, y: 5 })).toBe(false)
})
