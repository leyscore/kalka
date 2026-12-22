import { describe, expect, test } from 'bun:test'

import { INK, solid } from '#core-tests/helpers/canvas/stage'
import { placeOf } from '#core-tests/helpers/laid-out'

import { getAbsolutePositionFull, SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { computeAllLayouts } from '#core/layout'

type LayerType = Parameters<SceneGraph['createNode']>[0]

const FIXED = { primaryAxisSizing: 'FIXED', counterAxisSizing: 'FIXED' } as const
const STRETCHED_ROW = {
  layoutMode: 'HORIZONTAL',
  layoutAlignSelf: 'STRETCH',
  counterAxisSizing: 'HUG',
  primaryAxisSizing: 'FIXED'
} as const
const HUG = { primaryAxisSizing: 'HUG', counterAxisSizing: 'HUG' } as const

/** Adds layers one at a time; each has the size given, and the file's when `saved`. */
function document() {
  const graph = new SceneGraph()
  const add = (
    parent: SceneNode | null,
    type: LayerType,
    [width, height]: [number, number],
    set: Partial<SceneNode> = {},
    saved = false
  ) =>
    graph.createNode(type, parent?.id ?? graph.getPages()[0].id, {
      width,
      height,
      ...set,
      ...(saved ? { derivedLayout: { x: 0, y: 0, width, height } } : {})
    })
  return { graph, add }
}

// Figma saves, beside each layer, the box it had when the file was last open there.
describe('the size a file saved', () => {
  test('does not stop a hugging frame from being stretched, and centres in the stretched width', () => {
    const { graph, add } = document()
    const column = add(null, 'FRAME', [260, 150], { ...FIXED, layoutMode: 'VERTICAL' })
    const tile = add(
      column,
      'FRAME',
      [260, 60],
      {
        ...HUG,
        layoutMode: 'HORIZONTAL',
        primaryAxisAlign: 'CENTER',
        layoutAlignSelf: 'STRETCH',
        paddingLeft: 10,
        paddingRight: 10
      },
      true
    )
    const dot = add(tile, 'RECTANGLE', [100, 60])
    computeAllLayouts(graph)
    expect(dot.x).toBe(80)
  })

  test('is kept by a field whose only shown layer is flat', () => {
    const { graph, add } = document()
    const stroke = { ...solid(INK), weight: 1, align: 'OUTSIDE' as const }
    const ring = { paddingTop: 3, paddingRight: 3, paddingBottom: 3, paddingLeft: 3 }
    const paint = { fills: [solid(INK)], strokes: [stroke] }
    const frame = add(
      null,
      'FRAME',
      [206, 42],
      { ...HUG, ...ring, ...paint, layoutMode: 'VERTICAL' },
      true
    )
    const wrapper = add(frame, 'FRAME', [200, 36], { ...FIXED, layoutMode: 'VERTICAL', x: 3, y: 3 })
    const field = add(
      wrapper,
      'FRAME',
      [200, 36],
      {
        ...STRETCHED_ROW,
        paddingTop: 6,
        paddingBottom: 6,
        ...paint
      },
      true
    )
    add(field, 'TEXT', [90, 24], { text: 'Search', visible: false })
    add(field, 'LINE', [24, 0], { rotation: 90, strokes: [{ ...stroke, align: 'CENTER' }] })
    computeAllLayouts(graph)
    expect(placeOf(field)).toEqual([0, 0, 200, 36])
  })

  test('is what layers sharing a row get, not the size of their contents', () => {
    const { graph, add } = document()
    const row = add(null, 'FRAME', [210, 50], {
      ...FIXED,
      layoutMode: 'HORIZONTAL',
      itemSpacing: 10
    })
    const set = { layoutMode: 'HORIZONTAL', layoutGrow: 1 } as const
    const [first, second] = [12, 50].map((height) => add(row, 'INSTANCE', [100, height], set, true))
    add(first, 'RECTANGLE', [170, 12])
    computeAllLayouts(graph)
    expect([first, second].map(({ x, width }) => [x, width])).toEqual([
      [0, 100],
      [110, 100]
    ])
  })

  test.each([true, false])(
    'of a column or not (%p), a stretched label is as wide as it',
    (saved) => {
      const { graph, add } = document()
      const column = add(null, 'INSTANCE', [333, 70], { ...FIXED, layoutMode: 'VERTICAL' }, saved)
      const label = add(column, 'INSTANCE', [48, 15], STRETCHED_ROW)
      computeAllLayouts(graph)
      expect([label.x, label.width]).toEqual([0, 333])
    }
  )

  test('stays with a hidden label', () => {
    const { graph, add } = document()
    const column = add(null, 'FRAME', [300, 50], { ...FIXED, layoutMode: 'VERTICAL' })
    const label = add(column, 'INSTANCE', [250, 17], {
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'FIXED',
      counterAxisSizing: 'HUG',
      visible: false
    })
    const words = { text: 'Optional', textAutoResize: 'WIDTH_AND_HEIGHT' } as const
    add(label, 'TEXT', [55, 17], words, true)
    computeAllLayouts(graph)
    expect([label.width, label.height, label.visible]).toEqual([250, 17, false])
  })

  test('stays with an instance, which its row still places', () => {
    const { graph, add } = document()
    const row = add(null, 'FRAME', [150, 60], {
      ...FIXED,
      layoutMode: 'HORIZONTAL',
      primaryAxisAlign: 'MAX',
      counterAxisAlign: 'CENTER'
    })
    const chip = add(row, 'INSTANCE', [35, 24], {}, true)
    computeAllLayouts(graph)
    expect(placeOf(chip)).toEqual([115, 18, 35, 24])
  })
})

describe('text from a file', () => {
  test('that grows takes the width left to it, not the wider one it was given', () => {
    const { graph, add } = document()
    const row = add(null, 'INSTANCE', [180, 30], {
      ...FIXED,
      layoutMode: 'HORIZONTAL',
      itemSpacing: 6,
      paddingLeft: 9,
      paddingRight: 9
    })
    const icon = () => add(row, 'INSTANCE', [18, 18])
    icon()
    const label = add(row, 'TEXT', [150, 18], {
      text: 'Library',
      textAutoResize: 'HEIGHT',
      layoutGrow: 1,
      derivedLayout: { width: 114, height: 18 }
    })
    const arrow = icon()
    computeAllLayouts(graph)
    expect([label.x, label.width, arrow.x]).toEqual([33, 114, 153])
  })

  test('that stretches takes the width of its column, whatever was saved', () => {
    const { graph, add } = document()
    const padding = { paddingLeft: 25, paddingRight: 15 }
    const column = add(null, 'FRAME', [240, 90], { ...FIXED, ...padding, layoutMode: 'VERTICAL' })
    const text = add(column, 'TEXT', [390, 44], { layoutAlignSelf: 'STRETCH' }, true)
    graph.updateNode(text.id, { source: { ...text.source, format: 'fig', id: '7:21' } })
    computeAllLayouts(graph)
    expect([text.width, text.height]).toEqual([200, 44])
  })
})

test('a turned separator from a file still covers the same pixels', () => {
  const { graph, add } = document()
  const row = add(null, 'FRAME', [13, 30], { ...FIXED, layoutMode: 'HORIZONTAL', paddingLeft: 12 })
  const line = add(row, 'INSTANCE', [30, 1], { x: -2.5, y: 14.5, rotation: -90 })
  graph.updateNode(line.id, { source: { ...line.source, format: 'fig' } })
  const covered = () => {
    const { boundX, boundY, width, height } = getAbsolutePositionFull(line, graph)
    return { boundX, boundY, width, height }
  }
  const before = covered()
  computeAllLayouts(graph)
  expect(covered()).toEqual(before)
})
