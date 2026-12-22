import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { at, box, component, frame, section, stage, type Drawing } from '#core-tests/helpers/stage'

import { getAxisAlignedWorldBounds } from '@kalka/scene-graph/coordinate'
import type { Vector } from '@kalka/scene-graph/primitives'

// Where Figma desktop 126 puts what Cmd+D and Cmd+V make, seen in a view 800 wide and 600 high.

function canvas(...drawings: Drawing[]) {
  const drawn = stage(drawings, { getViewportSize: () => ({ width: 800, height: 600 }) })
  const { editor, page, select, id } = drawn
  const { graph, state } = editor
  const made = () => [...state.selectedIds].map((each) => expectDefined(graph.getNode(each), each))
  return {
    ...drawn,
    /** What is selected, as `[holder, x, y]`: a duplicate or a paste selects what it made. */
    made: () =>
      made().map(({ parentId, x, y }) => [
        parentId === page ? 'page' : graph.getNode(parentId ?? '')?.name,
        x,
        y
      ]),
    makes: made,
    /** The middle of the selected layer, on the page. */
    middle: () => {
      const { x, y, width, height } = getAxisAlignedWorldBounds(made()[0], graph)
      return [x + width / 2, y + height / 2].map(Math.round)
    },
    duplicate: (...names: string[]) => {
      if (names.length > 0) select(...names)
      editor.duplicateSelected()
    },
    copy: async (name: string) => {
      select(name)
      const { snapshot, html } = await editor.prepareCopy()
      return { snapshot: expectDefined(snapshot, 'what was copied'), html }
    },
    paste: async (
      { snapshot }: { snapshot: Parameters<typeof editor.pasteSnapshot>[0] },
      over: string[],
      cursor?: Vector
    ) => {
      editor.select(over.map(id))
      await editor.pasteSnapshot(snapshot, cursor)
    }
  }
}

describe('a duplicate', () => {
  test('of a layer covers it', () => {
    const { duplicate, made } = canvas(
      box('Alone', at(100, 110, 40, 40)),
      box('Other', at(190, 110, 40, 40)),
      frame('Card', at(0, 300, 200, 200), frame('Inner', at(50, 60, 40, 40)))
    )
    duplicate('Alone')
    expect(made()).toEqual([['page', 100, 110]])
    duplicate('Inner')
    expect(made()).toEqual([['Card', 50, 60]])
    duplicate('Alone', 'Other')
    expect(made()).toEqual([
      ['page', 100, 110],
      ['page', 190, 110]
    ])
  })

  type Free = [string, Drawing[], names: string[], made: [string, number, number][]]
  const free: Free[] = [
    ['next to it', [frame('Home', at(0, 0, 200, 150))], ['Home'], [['page', 240, 0]]],
    [
      'past what is in the way',
      [frame('Home', at(0, 0, 200, 150)), frame('Next', at(250, 0, 100, 100))],
      ['Home'],
      [['page', 390, 0]]
    ],
    [
      'in the same section',
      [
        section(
          'Flow',
          at(0, 0, 600, 300),
          frame('Next', at(140, 50, 100, 100)),
          frame('Home', at(20, 50, 100, 100))
        )
      ],
      ['Home'],
      [['Flow', 280, 50]]
    ],
    [
      'past all that are duplicated',
      [frame('Home', at(0, 0, 100, 100)), frame('Next', at(140, 0, 100, 100))],
      ['Home', 'Next'],
      [
        ['page', 280, 0],
        ['page', 420, 0]
      ]
    ]
  ]
  test.each(free)('of a screen goes to the first free place, %s', (_, drawings, names, places) => {
    const { duplicate, made } = canvas(...drawings)
    duplicate(...names)
    expect(made()).toEqual(places)
  })

  test('of a component is an instance, and of a variant another variant', () => {
    const { editor, page, duplicate, makes, id } = canvas(component('Button', at(0, 0, 100, 100)))
    duplicate('Button')
    expect(makes()).toMatchObject([{ type: 'INSTANCE', componentId: id('Button'), name: 'Button' }])
    const set = editor.graph.createNode('COMPONENT_SET', page, at(0, 300, 300, 140))
    const small = editor.graph.createNode('COMPONENT', set.id, { name: 'Size=S' })
    editor.select([small.id])
    duplicate()
    expect(makes()).toMatchObject([{ type: 'COMPONENT', parentId: set.id }])
  })
})

describe('duplicating again after the copies were moved', () => {
  test('makes an evenly spaced row of one layer', () => {
    const { editor, duplicate, made, makes } = canvas(box('A', at(100, 100, 40, 40)))
    duplicate('A')
    editor.graph.updateNode(makes()[0].id, { x: 160, y: 120 })
    const row = [2, 3].map(() => {
      duplicate()
      return made()
    })
    expect(row).toEqual([[['page', 220, 140]], [['page', 280, 160]]])
  })

  test('moves the next ones as much, each time', () => {
    const { editor, duplicate, made, makes } = canvas(
      frame('Card', at(0, 0, 900, 900), box('A', at(10, 10, 40, 40)), box('B', at(60, 10, 40, 40)))
    )
    duplicate('A', 'B')
    for (const { id, x, y } of makes()) editor.graph.updateNode(id, { x: x + 7, y: y + 50 })
    duplicate()
    expect(made()).toEqual([
      ['Card', 24, 110],
      ['Card', 74, 110]
    ])
    duplicate()
    expect(made()).toEqual([
      ['Card', 31, 160],
      ['Card', 81, 160]
    ])
  })

  test('does so for turned screens, whose places are rounded', () => {
    const turned = { width: 55, height: 20, rotation: 30 }
    const { editor, duplicate, makes } = canvas(
      frame('A', { x: 0, ...turned }),
      frame('B', { x: 120, ...turned })
    )
    duplicate('A', 'B')
    for (const { id, x } of makes()) editor.graph.updateNode(id, { x: x + 7 })
    const [{ x: moved }] = makes()
    duplicate()
    expect(makes()[0].x).toBeCloseTo(moved * 2, 6)
  })

  test('covers the copy when it was not moved, or another layer was selected', () => {
    const { editor, duplicate, made, makes } = canvas(
      box('A', at(100, 100, 40, 40)),
      box('B', at(300, 300, 40, 40))
    )
    duplicate('A')
    duplicate()
    expect(made()).toEqual([['page', 100, 100]])
    editor.graph.updateNode(makes()[0].id, { x: 160 })
    duplicate('B')
    expect(made()).toEqual([['page', 300, 300]])
  })
})

describe('a paste over a selected frame', () => {
  const card = (x: number, y: number) =>
    frame('Card', at(0, 0, 200, 200), box('Tag', at(x, y, 40, 40)))

  type Fit = [string, Drawing, size: number, place: [number, number]]
  const fits: Fit[] = [
    ['keeps the place it had in its own frame', card(20, 30), 200, [20, 30]],
    ['is centred where that is outside', card(150, 150), 100, [30, 30]],
    ['is centred on the one axis where that is outside', card(20, 150), 100, [20, 30]]
  ]
  test.each(fits)('%s', async (_, source, size, [x, y]) => {
    const { copy, paste, made } = canvas(source, frame('Target', at(300, 0, size, size)))
    await paste(await copy('Tag'), ['Target'])
    expect(made()).toEqual([['Target', x, y]])
  })

  test('lands in the frame of the layer selected, at its place on the page if it can', async () => {
    const { copy, paste, made } = canvas(
      box('Tag', at(20, 30, 40, 40)),
      frame('Target', at(300, 0, 200, 200), box('Inner', at(100, 100, 40, 40)))
    )
    // On the page it was to the left of the frame, and at a height within it.
    await paste(await copy('Tag'), ['Inner'])
    expect(made()).toEqual([['Target', 80, 30]])
  })

  test('goes under the cursor, however the frame is turned', async () => {
    const { editor, id, copy, paste, middle, made } = canvas(
      box('Tag', at(0, 0, 50, 30)),
      frame('Target', at(300, 100, 200, 200))
    )
    const tag = await copy('Tag')
    for (const turn of [{}, { rotation: 90 }, { rotation: 0, flipX: true }]) {
      editor.graph.updateNode(id('Target'), turn)
      await paste(tag, ['Target'], { x: 420, y: 160 })
      expect(made()[0][0]).toBe('Target')
      expect(middle()).toEqual([420, 160])
    }
  })

  test('does the same when it comes back from the Figma clipboard', async () => {
    const { editor, copy, select, made } = canvas(
      box('Tag', at(600, 600, 240, 160)),
      frame('Target', at(1000, 1000, 400, 240))
    )
    Object.assign(editor.state, { panX: -900, panY: -900 })
    const { html } = await copy('Tag')
    select('Target')
    await editor.pasteFromHTML(html)
    expect(made()).toEqual([['Target', 80, 40]])
  })
})

test('an instance never lands inside its own component, but over it', async () => {
  const { editor, page, id, copy, paste, made, stack } = canvas(
    component('Card', at(260, 0, 160, 100), frame('Body', at(10, 10, 100, 60)))
  )
  const placed = expectDefined(
    editor.graph.createInstance(id('Card'), page, { x: 460 }),
    'instance'
  )
  editor.select([placed.id])
  const { snapshot } = await editor.prepareCopy()
  const instance = { snapshot: expectDefined(snapshot, 'what was copied') }
  const inside = stack(id('Card'))

  await paste(instance, ['Card'])
  expect(made()).toEqual([['page', 260, 0]])
  await paste(instance, ['Body'])
  expect(made()).toEqual([['page', 240, -10]])
  expect(stack(id('Card'))).toEqual(inside)
  expect(await copy('Body')).toBeDefined()
})

describe('a paste over nothing', () => {
  const far = (editor: ReturnType<typeof canvas>['editor']) =>
    Object.assign(editor.state, { panX: -20000, panY: -20000 })
  const screens = () => [
    box('Loose', at(20, 30, 40, 40)),
    frame('Screen', at(100, 100, 300, 200), box('Title', at(40, 50, 60, 30))),
    section('Flow', at(420, 100, 300, 300), box('Note', at(30, 40, 40, 40)))
  ]

  test.each([
    ['Loose', 'page', 20, 30],
    ['Title', 'Screen', 40, 50],
    ['Note', 'Flow', 30, 40]
  ])('puts %s back where it was, in the %s', async (name, holder, x, y) => {
    const { copy, paste, made } = canvas(...screens())
    await paste(await copy(name), [])
    expect(made()).toEqual([[holder, x, y]])
  })

  test.each(['Loose', 'Title'])(
    'puts %s in the middle of the view if it was out of it',
    async (name) => {
      const { editor, copy, paste, made, middle } = canvas(...screens())
      const copied = await copy(name)
      editor.state.zoom = 0.2
      far(editor)
      await paste(copied, [])
      expect(made()[0][0]).toBe('page')
      // 20000 and half the view, at a fifth of the size.
      expect(middle()).toEqual([102000, 101500])
    }
  )

  test('uses the page when the frame it came from is gone', async () => {
    const { editor, id, copy, paste, made } = canvas(...screens())
    const copied = await copy('Title')
    editor.graph.deleteNode(id('Screen'))
    await paste(copied, [])
    expect(made()[0][0]).toBe('page')
  })
})
