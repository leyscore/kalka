import { expect, test } from 'bun:test'

import { computeAutoLayoutIndicatorForFrame } from '#vue/shared/input/auto-layout'

import { createMoveHarness } from './harness'

/** A row that runs from the right: `first` from 220 to 270, then `second` from 150 to 210. */
function row() {
  const harness = createMoveHarness()
  const { node, page } = harness
  const frame = node('FRAME', page, {
    layoutMode: 'HORIZONTAL',
    layoutDirection: 'RTL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED',
    width: 300,
    height: 80,
    paddingRight: 30,
    itemSpacing: 10
  })
  const first = node('RECTANGLE', frame.id, { x: 220, width: 50, height: 30 })
  const second = node('RECTANGLE', frame.id, { x: 150, width: 60, height: 30 })
  return { ...harness, frame, first, second }
}

test.each([
  [290, 0, 275],
  [215, 1, 215],
  [100, 2, 145]
])('a layer held at %d goes in at %d, where the line is at %d', (pointer, index, line) => {
  const { editor, frame } = row()
  computeAutoLayoutIndicatorForFrame(frame, pointer, 40, editor)
  expect(editor.state.layoutInsertIndicator).toMatchObject({ index, x: line })
})

test('a layer shaken in its place keeps it', () => {
  const { editor, frame, first, second, drag, childIds } = row()
  drag([second.id], [180, 15], [180, 15], {}, (move) => {
    move.dragging = true
    editor.setLayoutInsertIndicator({
      parentId: frame.id,
      index: 0,
      x: 0,
      y: 0,
      length: 0,
      direction: 'VERTICAL'
    })
  })
  expect(childIds(frame.id)).toEqual([first.id, second.id])
})
