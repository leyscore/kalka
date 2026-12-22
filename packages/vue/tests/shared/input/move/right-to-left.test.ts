import { afterEach, expect, test } from 'bun:test'

import { setStage, strikeStages } from '#vue-tests/shared/input/stage'

import { computeAutoLayoutIndicatorForFrame } from '#vue/shared/input/auto-layout'

afterEach(strikeStages)

/** A row that runs from the right: `first` from 220 to 270, then `second` from 150 to 210. */
function rowStage() {
  return setStage({
    row: [
      'FRAME',
      [0, 0, 300, 80],
      {
        layoutMode: 'HORIZONTAL',
        layoutDirection: 'RTL',
        primaryAxisSizing: 'FIXED',
        counterAxisSizing: 'FIXED',
        paddingRight: 30,
        itemSpacing: 10
      },
      { first: ['RECTANGLE', [220, 0, 50, 30]], second: ['RECTANGLE', [150, 0, 60, 30]] }
    ]
  })
}

test.each([
  [290, 0, 275],
  [215, 1, 215],
  [100, 2, 145]
])('a layer held at %d goes in at %d, where the line is at %d', (pointer, index, line) => {
  const { editor, layer } = rowStage()
  computeAutoLayoutIndicatorForFrame(layer('row'), pointer, 40, editor)
  expect(editor.state.layoutInsertIndicator).toMatchObject({ index, x: line })
})

test('a layer shaken in its place keeps it', () => {
  const stage = rowStage()
  stage.drag('second', [180, 15], [180, 15], {
    pressed(move) {
      move.dragging = true
      stage.editor.setLayoutInsertIndicator({
        parentId: stage.id('row'),
        index: 0,
        x: 0,
        y: 0,
        length: 0,
        direction: 'VERTICAL'
      })
    }
  })
  expect(stage.outline()).toBe('row(first second)')
})
