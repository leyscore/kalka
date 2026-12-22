import { afterEach, describe, expect, test } from 'bun:test'

import { setStage, strikeStages, type Sketch } from '#vue-tests/shared/input/stage'

// Where Figma desktop 126 drops layers, as seen by dragging them there with a mouse.

afterEach(strikeStages)

const square = (x: number, y = 0, side = 200): Sketch[1] => [x, y, side, side]
const box = (x: number, y = 0, props = {}): Sketch => ['RECTANGLE', square(x, y, 40), props]

describe('the cursor decides which frame takes a layer', () => {
  test('a frame takes it with most of the layer still outside', () => {
    const stage = setStage({ frame: ['FRAME', square(0)], box: ['RECTANGLE', square(400, 0, 100)] })
    stage.drag('box', [405, 5], [190, 100])
    expect(stage.outline()).toBe('frame(box)')
  })

  test('a frame lets it go once the cursor is out, and undo puts it back', () => {
    const stage = setStage({ frame: ['FRAME', square(0), {}, { box: box(160, 80) }] })
    stage.drag('box', [198, 100], [212, 100])
    expect(stage.outline()).toBe('frame box')
    expect(stage.spot('box')).toEqual([174, 80])

    stage.editor.undoAction()
    expect(stage.outline()).toBe('frame(box)')
  })

  test('undo puts layers back between the ones they were taken from', () => {
    const stage = setStage({
      frame: ['FRAME', square(0), {}, { a: box(0), b: box(50), c: box(100), d: box(150) }],
      other: ['FRAME', square(600)]
    })
    stage.drag(['c', 'a'], [20, 20], [700, 100])
    const moved = stage.outline()
    expect(moved).toStartWith('frame(b d) other(')

    stage.editor.undoAction()
    expect(stage.outline()).toBe('frame(a b c d) other')
    stage.editor.redoAction()
    expect(stage.outline()).toBe(moved)
  })

  test('a group keeps its layers over the page, but not over a frame', () => {
    const stage = setStage({
      group: ['GROUP', square(0), {}, { box: box(0), other: box(160, 160) }],
      frame: ['FRAME', square(600)]
    })
    stage.drag('box', [20, 20], [400, 100])
    expect(stage.outline()).toBe('group(box other) frame')
    stage.drag('box', [400, 100], [700, 100])
    expect(stage.outline()).toBe('group(other) frame(box)')
  })

  test.each<[string, Sketch]>([
    ['a group', ['GROUP', square(0)]],
    ['a locked frame', ['FRAME', square(0), { locked: true }]]
  ])('%s takes nothing', (_, target) => {
    const stage = setStage({ target, box: box(600) })
    stage.drag('box', [620, 20], [100, 100])
    expect(stage.outline()).toBe('target box')
    expect(stage.spot('box')).toEqual([80, 80])
  })

  test('a section takes the layers it is moved over, when it covers them whole', () => {
    const stage = setStage({
      section: ['SECTION', square(400)],
      covered: box(50, 50),
      sticksOut: ['RECTANGLE', [180, 50, 60, 40]]
    })
    stage.drag('section', [500, 100], [100, 100])
    expect(stage.outline()).toBe('section(covered) sticksOut')

    stage.editor.undoAction()
    expect(stage.outline()).toBe('section covered sticksOut')
    expect(stage.spot('section')).toEqual([400, 0])
  })
})

test('locked layers of a selection stay where they are', () => {
  const stage = setStage({ free: box(0), stuck: box(100, 0, { locked: true }) })
  stage.drag(['free', 'stuck'], [20, 20], [20, 120])
  expect([stage.spot('free'), stage.spot('stuck')]).toEqual([
    [0, 100],
    [100, 0]
  ])
})

describe('keys held during a move', () => {
  test('Space: the layer stays in its frame, wherever it goes', () => {
    const stage = setStage({
      home: ['FRAME', square(0), {}, { box: box(80, 80) }],
      other: ['FRAME', square(300)]
    })
    stage.drag('box', [100, 100], [400, 100], {
      pressed(move) {
        move.keepParents = true
      }
    })
    expect(stage.outline()).toBe('home(box) other')
    expect(stage.spot('box')).toEqual([380, 80])
  })

  test('Shift: the layer follows the axis it went furthest on', () => {
    const stage = setStage({ box: box(400, 50) })
    stage.drag('box', [420, 70], [520, 160], { shiftKey: true })
    expect(stage.spot('box')).toEqual([500, 50])
    stage.drag('box', [520, 70], [550, 170], { shiftKey: true })
    expect(stage.spot('box')).toEqual([500, 150])
  })
})

describe('Control drops into auto layout, out of the flow', () => {
  const row = (holds: Record<string, Sketch> = {}): Sketch => [
    'FRAME',
    [0, 0, 300, 100],
    { layoutMode: 'HORIZONTAL' },
    holds
  ]
  const children = (): Record<string, Sketch> => ({
    a: ['RECTANGLE', [10, 10, 60, 60]],
    b: ['RECTANGLE', [80, 10, 60, 60]]
  })
  const control = { ctrlKey: true }

  test('the layer stays where it is shown, and undo puts it back in the flow', () => {
    const stage = setStage({ row: row(), box: box(400, 50) })
    stage.drag('box', [420, 70], [75, 50], control)
    expect(stage.outline()).toBe('row(box)')
    expect(stage.layer('box')).toMatchObject({ layoutPositioning: 'ABSOLUTE', x: 55, y: 30 })

    stage.editor.undoAction()
    expect(stage.outline()).toBe('row box')
    expect(stage.layer('box').layoutPositioning).toBe('AUTO')
  })

  test('a layer from elsewhere goes between the children around the cursor', () => {
    const stage = setStage({ row: row(children()), box: box(400, 50) })
    stage.drag('box', [420, 70], [75, 50], control)
    expect(stage.outline()).toBe('row(a box b)')

    stage.editor.undoAction()
    expect(stage.outline()).toBe('row(a b) box')

    stage.editor.redoAction()
    expect(stage.outline()).toBe('row(a box b)')
    expect(stage.spot('box')).toEqual([55, 30])
  })

  test('a layer of the frame goes in front of the others', () => {
    const stage = setStage({ row: row(children()) })
    stage.drag('a', [40, 40], [60, 60], control)
    expect(stage.outline()).toBe('row(b a)')
    expect(stage.layer('a')).toMatchObject({ layoutPositioning: 'ABSOLUTE', x: 30, y: 30 })
  })
})
