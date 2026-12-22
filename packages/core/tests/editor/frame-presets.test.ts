import { describe, expect, test } from 'bun:test'

import { at, box, doAndUndo, frame, stage, type Drawing } from '#core-tests/helpers/stage'

import { computeLayout } from '@kalka/core/layout'
import type { SceneNode } from '@kalka/scene-graph'

const phone = { name: 'iPhone Air', width: 420, height: 912 }
const preset = (width: number, height: number) => ({ name: 'Custom', width, height })
const row = { layoutMode: 'HORIZONTAL', counterAxisSizing: 'FIXED' } as const
const fixedRow = { ...row, primaryAxisSizing: 'FIXED' } as const

test('a frame made from a preset is centered on the view, selected, and undone at once', () => {
  const { editor, select, selected, stack, result } = stage([box('Before')], {
    getViewportSize: () => ({ width: 1000, height: 800 })
  })
  Object.assign(editor.state, { panX: 100, panY: 50, zoom: 2 })
  select('Before')
  editor.setTool('FRAME')

  const seen = () => [stack(), selected()]
  expect(doAndUndo(editor, seen, () => editor.createFrameFromPreset(phone))).toEqual([
    ['Before', 'iPhone Air'],
    ['iPhone Air']
  ])
  expect(result()).toMatchObject({ type: 'FRAME', ...at(-10, -281, 420, 912) })
  expect(editor.state.activeTool).toBe('SELECT')
})

interface Resizing {
  what: string
  to: ReturnType<typeof preset>
  drawing: Drawing
  /** The fields to watch on some of the layers, before and after. */
  seen: Record<string, [before: Partial<SceneNode>, after: Partial<SceneNode>]>
}

/** Each resizes the layer called Frame. */
const RESIZINGS: Resizing[] = [
  {
    what: 'keeps its name and stops sizing itself',
    to: { name: 'Desktop', width: 1440, height: 1024 },
    drawing: frame(
      'Frame',
      {
        ...at(0, 0, 420, 912),
        primaryAxisSizing: 'HUG',
        counterAxisSizing: 'HUG',
        layoutGrow: 1,
        layoutAlignSelf: 'STRETCH'
      },
      frame(
        'Stretched',
        { ...at(20, 30, 100, 80), horizontalConstraint: 'STRETCH' },
        box('Pinned right', { ...at(10, 15, 20, 25), horizontalConstraint: 'MAX' })
      )
    ),
    seen: {
      Frame: [
        {
          width: 420,
          height: 912,
          primaryAxisSizing: 'HUG',
          counterAxisSizing: 'HUG',
          layoutGrow: 1,
          layoutAlignSelf: 'STRETCH'
        },
        {
          width: 1440,
          height: 1024,
          primaryAxisSizing: 'FIXED',
          counterAxisSizing: 'FIXED',
          layoutGrow: 0,
          layoutAlignSelf: 'MIN'
        }
      ],
      Stretched: [
        { x: 20, width: 100 },
        { x: 20, width: 1120 }
      ],
      'Pinned right': [
        { x: 10, width: 20 },
        { x: 1030, width: 20 }
      ]
    }
  },
  {
    what: 'has the exact size in a row that stretches what is in it',
    to: preset(200, 300),
    drawing: frame(
      'Row',
      { ...at(0, 0, 500, 500), ...fixedRow, counterAxisAlign: 'STRETCH' },
      frame('Frame', { ...at(0, 0, 100, 100), layoutAlignSelf: 'AUTO' })
    ),
    seen: {
      Frame: [
        { width: 100, height: 500, layoutAlignSelf: 'AUTO' },
        { width: 200, height: 300, layoutAlignSelf: 'MIN' }
      ]
    }
  },
  {
    what: 'has the exact size in the cell of a grid it filled',
    to: preset(200, 300),
    drawing: frame(
      'Grid',
      {
        ...at(0, 0, 500, 500),
        layoutMode: 'GRID',
        gridTemplateColumns: [{ sizing: 'FR', value: 1 }],
        gridTemplateRows: [{ sizing: 'FR', value: 1 }]
      },
      frame('Frame', {
        ...at(0, 0, 100, 100),
        layoutMode: 'HORIZONTAL',
        layoutGrow: 1,
        layoutAlignSelf: 'STRETCH'
      })
    ),
    seen: {
      Frame: [
        { width: 500, height: 500, layoutGrow: 1, layoutAlignSelf: 'STRETCH' },
        { width: 200, height: 300, layoutGrow: 0, layoutAlignSelf: 'MIN' }
      ]
    }
  },
  {
    what: 'moves a pinned layer with the rows that grow around it',
    to: preset(200, 100),
    drawing: frame(
      'Frame',
      { ...at(0, 0, 100, 100), ...fixedRow },
      frame(
        'Outer',
        { ...at(0, 0, 100, 100), ...fixedRow, layoutGrow: 1 },
        frame(
          'Inner',
          { ...at(0, 0, 100, 100), ...fixedRow, layoutGrow: 1 },
          box('Pinned', {
            ...at(80, 0),
            layoutPositioning: 'ABSOLUTE',
            horizontalConstraint: 'MAX'
          })
        )
      )
    ),
    seen: {
      Outer: [{ width: 100 }, { width: 200 }],
      Inner: [{ width: 100 }, { width: 200 }],
      Pinned: [{ x: 80 }, { x: 180 }]
    }
  },
  {
    what: 'puts back exactly what rounding lost',
    to: preset(393, 852),
    drawing: frame(
      'Frame',
      at(0, 0, 100, 100),
      box('Centered', { ...at(10, 0), horizontalConstraint: 'CENTER' })
    ),
    seen: { Centered: [{ x: 10 }, { x: 157 }] }
  },
  {
    what: 'leaves a layer pinned in a frame that keeps hugging what it holds',
    to: preset(200, 100),
    drawing: frame(
      'Frame',
      at(0, 0, 100, 100),
      frame(
        'Hugging',
        {
          ...at(0, 0, 50, 50),
          ...row,
          primaryAxisSizing: 'HUG',
          horizontalConstraint: 'STRETCH'
        },
        box('Held', at(0, 0, 50, 10)),
        box('Pinned', { ...at(40, 0), layoutPositioning: 'ABSOLUTE', horizontalConstraint: 'MAX' })
      )
    ),
    seen: {
      Hugging: [{ width: 50 }, { width: 50 }],
      Pinned: [{ x: 40 }, { x: 40 }]
    }
  }
]

describe('a frame resized to a preset', () => {
  test.each(RESIZINGS)('$what', ({ to, drawing, seen }) => {
    const { editor, id, layer } = stage([drawing])
    for (const name of [drawing.look.name ?? '', 'Hugging']) {
      if (editor.graph.getNode(id(name))?.layoutMode !== 'NONE')
        computeLayout(editor.graph, id(name))
    }
    const expectSeen = (when: 0 | 1) => {
      for (const [name, states] of Object.entries(seen))
        expect(layer(name)).toMatchObject({ name, ...states[when] })
    }
    expectSeen(0)
    editor.resizeFrameToPreset(id('Frame'), to)
    expect(layer('Frame')).toMatchObject({ width: to.width, height: to.height })
    expectSeen(1)
    editor.undoAction()
    expectSeen(0)
    editor.redoAction()
    expectSeen(1)
  })
})
