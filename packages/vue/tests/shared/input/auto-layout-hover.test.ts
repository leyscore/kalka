import { afterEach, describe, expect, test } from 'bun:test'

import { setStage, strikeStages, type Sketch } from '#vue-tests/shared/input/stage'

import { autoLayoutValueAnchor, resolveAutoLayoutHover } from '#vue/shared/input/auto-layout-hover'

afterEach(strikeStages)

/** A selected column from (100, 100), whose layers end at 152, 208 and 228, with room below. */
function column(props: Sketch[2] = {}) {
  const s = setStage({
    column: [
      'FRAME',
      [100, 100, 280, 160],
      {
        layoutMode: 'VERTICAL',
        itemSpacing: 8,
        paddingTop: 20,
        paddingRight: 20,
        paddingBottom: 20,
        paddingLeft: 20,
        ...props
      },
      {
        title: ['TEXT', [20, 20, 240, 32]],
        body: ['TEXT', [20, 60, 240, 48]],
        bar: ['RECTANGLE', [20, 116, 180, 12]]
      }
    ]
  })
  s.select('column')
  return s
}

describe('the pointer over a selected auto layout frame', () => {
  test.each([
    ['its padding', [375, 130], { kind: 'padding', side: 'right' }],
    ['the handle of its padding', [240, 105], { kind: 'padding-value', side: 'top' }],
    ['a gap', [130, 212], { kind: 'spacing', index: 1 }],
    ['the handle of a gap', [240, 156], { kind: 'spacing-value', index: 0 }],
    ['a layer in it', [130, 180], { kind: 'children', index: 1 }],
    ['the room it has left', [240, 235], { kind: 'frame' }]
  ] as const)('finds %s', (_, [x, y], found) => {
    expect(resolveAutoLayoutHover(x, y, column().editor)).toMatchObject(found)
  })

  test('finds nothing beside it', () => {
    expect(resolveAutoLayoutHover(90, 90, column().editor)).toBeNull()
  })
})

test('the handle of a gap is in the middle between the paddings, where its value is edited', () => {
  const { editor, id } = column({ paddingRight: 60 })
  const at = autoLayoutValueAnchor(editor, id('column'), 'itemSpacing', 0)
  expect(at).toEqual({ x: 220, y: 156 })
  expect(resolveAutoLayoutHover(220, 156, editor)).toMatchObject({
    kind: 'spacing-value',
    index: 0
  })
})
