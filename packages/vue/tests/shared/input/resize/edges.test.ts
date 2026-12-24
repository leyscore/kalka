import { afterEach, describe, expect, test } from 'bun:test'

import { setStage, strikeStages, type Sketch } from '#vue-tests/shared/input/stage'

import { selectionResizeAt, tryStartResize } from '#vue/shared/input/resize/start'
import { pressSelection } from '#vue/shared/input/select'
import type { DragState } from '#vue/shared/input/types'

afterEach(strikeStages)

/** A page in auto layout with room at its bottom, and a layer in it. */
const PAGE: Sketch = [
  'FRAME',
  [100, 100, 400, 300],
  { layoutMode: 'VERTICAL', paddingTop: 40, paddingBottom: 40, paddingLeft: 40 },
  { box: ['RECTANGLE', [40, 40, 200, 100]] }
]

/** What a press on the selected page starts dragging. */
function pressed(cx: number, cy: number, zoom = 1): DragState | null {
  const s = setStage({ page: PAGE })
  s.editor.state.zoom = zoom
  s.select('page')
  let drag: DragState | null = null
  const nothing = () => null
  pressSelection(
    { cx, cy, sx: cx, sy: cy, event: { altKey: false } as MouseEvent },
    {
      editor: s.editor,
      hitFns: {
        hitTestInScope: nothing,
        isInsideContainerBounds: () => false,
        hitTestSectionTitle: nothing,
        hitTestComponentLabel: nothing,
        hitTestFrameTitle: nothing
      },
      setDrag: (started) => (drag = started),
      pressEditedText: () => false
    }
  )
  return drag
}

describe('the edges of the selected layer', () => {
  test.each([
    ['bottom', 180, 399, 's'],
    ['bottom, from outside', 180, 404, 's'],
    ['top', 180, 101, 'n'],
    ['left', 101, 180, 'w'],
    ['right', 499, 180, 'e']
  ])('resize it at the %s, over its padding', (_, x, y, handle) => {
    expect(pressed(x, y)).toMatchObject({ type: 'resize', handle })
  })

  test('leave the padding to drag further in, at every zoom', () => {
    expect(pressed(180, 390)).toMatchObject({
      type: 'auto-layout-value',
      fields: ['paddingBottom']
    })
    expect(pressed(180, 398, 4)).toMatchObject({ type: 'auto-layout-value' })
    expect(pressed(300, 380)).toMatchObject({ type: 'auto-layout-value' })
  })

  test('leave room to move a small layer, and do nothing on one with no thickness', () => {
    const s = setStage({
      small: ['RECTANGLE', [0, 0, 100, 12]],
      line: ['LINE', [0, 50, 100, 0]],
      locked: ['FRAME', [0, 100, 100, 100], { locked: true }]
    })
    const handleAt = (name: string, x: number, y: number) => {
      s.select(name)
      return selectionResizeAt(x, y, s.editor)?.handle
    }
    expect(handleAt('small', 25, 2)).toBe('n')
    expect(handleAt('small', 25, 6)).toBeUndefined()
    expect(handleAt('line', 25, 50)).toBeUndefined()
    expect(handleAt('locked', 25, 100)).toBeUndefined()
  })

  test('are left alone when several layers are selected, but under the handles of their box', () => {
    const s = setStage({ a: ['FRAME', [0, 0, 100, 100]], b: ['FRAME', [104, 0, 100, 100]] })
    s.select('a', 'b')
    expect(tryStartResize(102, 25, s.editor)).toBeNull()
    expect(tryStartResize(100, 50, s.editor)).toBeNull()
    expect(tryStartResize(0, 50, s.editor)).toMatchObject({ nodeId: s.id('a'), handle: 'w' })
    expect(tryStartResize(204, 100, s.editor)).toMatchObject({ nodeId: s.id('b'), handle: 'se' })
  })

  test('leave a page of screens to move together when each shows a few pixels wide', () => {
    const screens = Array.from({ length: 5 }, (_, index): [string, Sketch] => [
      `screen ${index}`,
      ['FRAME', [index * 1500, 0, 1440, 900]]
    ])
    const s = setStage(Object.fromEntries(screens))
    s.editor.state.zoom = 0.008
    s.select(...screens.map(([name]) => name))
    expect(tryStartResize(2200, 450, s.editor)).toBeNull()
    expect(tryStartResize(4900, 450, s.editor)).toBeNull()
  })
})
