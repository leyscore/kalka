import { afterEach, describe, expect, test } from 'bun:test'

import { setStage, strikeStages, type Sketch } from '#vue-tests/shared/input/stage'

import { autoLayoutInsertIndex } from '#vue/shared/input/auto-layout'
import { clickSelectsInside, pressesSelection } from '#vue/shared/input/select/move'

// How component sets, groups and auto layout take part in a move in Figma desktop 126.

afterEach(strikeStages)

describe('a component set', () => {
  const buttons = (): Sketch => [
    'COMPONENT_SET',
    [0, 0, 300, 140],
    {},
    { small: ['COMPONENT', [20, 20, 60, 60]], large: ['COMPONENT', [180, 20, 100, 100]] }
  ]

  test('keeps a variant dropped over it, another variant included', () => {
    const stage = setStage({ set: buttons() })
    stage.drag('small', [50, 50], [100, 70])
    stage.drag('small', [100, 70], [230, 70])
    expect(stage.outline()).toBe('set(small large)')
  })

  test('lets a variant go to a frame, then to the page', () => {
    const stage = setStage({ set: buttons(), frame: ['FRAME', [500, 0, 200, 200]] })
    stage.drag('small', [50, 50], [600, 100])
    expect(stage.outline()).toBe('set(large) frame(small)')
    stage.drag('small', [600, 100], [600, 500])
    expect(stage.outline()).toBe('set(large) frame small')
  })

  test('takes no component from outside, and neither does a component', () => {
    const stage = setStage({
      set: buttons(),
      card: ['COMPONENT', [0, 400, 200, 200]],
      loose: ['COMPONENT', [600, 0, 60, 60]]
    })
    stage.drag('loose', [630, 30], [150, 100])
    expect(stage.outline()).toBe('set(small large) card loose')
    stage.drag('loose', [150, 100], [100, 500])
    expect(stage.outline()).toBe('set(small large) card loose')
  })
})

test('Option-dragging a main component leaves it there and drops an instance of it', () => {
  const stage = setStage({ card: ['COMPONENT', [0, 0, 100, 100]] })
  stage.drag('card', [50, 50], [300, 50], { copy: true })
  const { graph, state } = stage.editor
  const [copy] = [...state.selectedIds].map((id) => graph.getNode(id))
  expect(copy).toMatchObject({ type: 'INSTANCE', componentId: stage.id('card'), name: 'card' })
  expect(copy?.x).toBe(250)
  expect(stage.spot('card')).toEqual([0, 0])
})

describe('a layer that wraps others', () => {
  const pair = (type: 'GROUP' | 'BOOLEAN_OPERATION' = 'GROUP'): Sketch => [
    type,
    [0, 0, 160, 160],
    {},
    { a: ['RECTANGLE', [0, 0, 60, 60]], b: ['RECTANGLE', [100, 100, 60, 60]] }
  ]

  test.each(['GROUP', 'BOOLEAN_OPERATION'] as const)(
    '%s closes around its layers after a move, and none of them jumps',
    (type) => {
      const stage = setStage({ pair: pair(type) })
      stage.drag('a', [20, 20], [300, 300])
      expect(stage.layer('pair')).toMatchObject({ x: 100, y: 100, width: 240, height: 240 })
      expect([stage.spot('a'), stage.spot('b')]).toEqual([
        [280, 280],
        [100, 100]
      ])

      stage.editor.undoAction()
      expect(stage.layer('pair')).toMatchObject({ x: 0, y: 0, width: 160, height: 160 })
      expect(stage.spot('a')).toEqual([0, 0])
    }
  )

  test('closes around a nudged layer too', () => {
    const stage = setStage({ pair: pair() })
    stage.select('a')
    stage.editor.nudgeSelected(-20, 0)
    stage.editor.flushNudge()
    expect(stage.layer('pair')).toMatchObject({ x: -20, width: 180 })
  })

  test('goes away with its last layer, until undo', () => {
    const stage = setStage({ pair: pair(), frame: ['FRAME', [400, 0, 300, 300]] })
    stage.drag(['a', 'b'], [30, 30], [450, 50])
    expect(stage.outline()).toBe('frame(a b)')

    stage.editor.undoAction()
    expect(stage.outline()).toBe('pair(a b) frame')
  })
})

describe('an auto layout frame', () => {
  const flow = (width: number, height: number, count: number, props = {}): Sketch => [
    'FRAME',
    [0, 0, width, height],
    {
      layoutMode: 'HORIZONTAL',
      itemSpacing: 10,
      paddingLeft: 10,
      paddingTop: 10,
      paddingRight: 10,
      ...props
    },
    Object.fromEntries(
      Array.from({ length: count }, (_, at): [string, Sketch] => [
        `item${at}`,
        ['RECTANGLE', [0, 0, 60, 60]]
      ])
    )
  ]

  test('closes the gap a layer leaves when it is dropped on the page', () => {
    const stage = setStage({ row: flow(300, 100, 2) })
    stage.editor.runLayoutForNode(stage.id('row'))
    stage.drag('item0', [40, 40], [500, 300])
    expect(stage.outline()).toBe('row(item1) item0')
    expect(stage.spot('item0')).toEqual([470, 270])
    expect(stage.spot('item1')).toEqual([10, 10])

    stage.editor.undoAction()
    expect(stage.outline()).toBe('row(item0 item1)')
    expect([stage.spot('item0'), stage.spot('item1')]).toEqual([
      [10, 10],
      [80, 10]
    ])
  })

  test('that wraps counts the lines above the cursor', () => {
    const stage = setStage({
      grid: flow(160, 200, 3, { layoutWrap: 'WRAP', counterAxisSpacing: 10 })
    })
    stage.editor.runLayoutForNode(stage.id('grid'))
    const slotAt = (x: number, y: number) =>
      autoLayoutInsertIndex(stage.layer('grid'), x, y, stage.editor, new Set())
    expect([slotAt(100, 40), slotAt(20, 110), slotAt(100, 110)]).toEqual([1, 2, 3])
  })
})

describe('a press inside the selection', () => {
  test('drags the selected frame, though a click would select the layer under it', () => {
    const child: Sketch = ['RECTANGLE', [50, 50, 60, 60]]
    const card: Sketch = ['FRAME', [50, 50, 300, 300], {}, { child }]
    const stage = setStage({ screen: ['FRAME', [0, 0, 500, 500], {}, { card }] })
    stage.select('card')
    expect(pressesSelection(stage.layer('child'), 130, 130, stage.editor)).toBe(true)
    expect(clickSelectsInside(stage.layer('child'), stage.editor)).toBe(true)
  })

  test('keeps to the selected layer of a group, or to the group selected as a whole', () => {
    const stage = setStage({
      group: ['GROUP', [0, 0, 160, 160], {}, { child: ['RECTANGLE', [0, 0, 60, 60]] }]
    })
    const pressesAt = (x: number, y: number) =>
      pressesSelection(stage.layer('group'), x, y, stage.editor)
    stage.select('child')
    expect(pressesAt(20, 20)).toBe(true)
    expect(pressesAt(120, 120)).toBe(false)
    stage.select('group')
    expect(clickSelectsInside(stage.layer('child'), stage.editor)).toBe(false)
  })
})
