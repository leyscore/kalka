import { afterEach, describe, expect, test } from 'bun:test'

import { setStage, strikeStages, type Sketch } from '#vue-tests/shared/input/stage'

import { effectiveFigmaRawNodeFields } from '@kalka/fig'
import { getSharedStyles, type Effect, type Fill, type SceneNode } from '@kalka/scene-graph'

import { sharedStyleDetachPatch, sharedStylePatch } from '#vue/controls/shared-style/model'

afterEach(strikeStages)

const BLACK = { r: 0, g: 0, b: 0, a: 1 }

const paint = (r: number, b: number): Fill => ({
  type: 'SOLID',
  color: { ...BLACK, r, b },
  opacity: 1,
  visible: true
})
const RED = paint(1, 0)
const BLUE = paint(0, 1)
const SHADOW: Effect = {
  type: 'DROP_SHADOW',
  color: { ...BLACK, a: 0.25 },
  offset: { x: 0, y: 4 },
  radius: 8,
  spread: 0,
  visible: true
}

const layer = (type: 'RECTANGLE' | 'TEXT' | 'FRAME', props: Partial<SceneNode> = {}): Sketch => [
  type,
  [0, 0, 50, 50],
  props
]

test('the styles of a document are the hidden layers that define them', () => {
  const definition = { name: 'Brand/Primary', sharedStyleType: 'FILL', internalOnly: true } as const
  const s = setStage({ style: layer('RECTANGLE', definition), box: layer('RECTANGLE') })
  const { graph } = s.editor
  const source = { ...s.layer('style').source, id: '1:20', format: 'fig' as const }
  graph.setNodeFieldsRaw(s.id('style'), { source })
  expect(getSharedStyles(graph, 'fill')).toEqual([
    { id: '1:20', nodeId: s.id('style'), name: 'Brand/Primary', type: 'FILL' }
  ])
})

describe('a style', () => {
  const type = { fontSize: 24, fontWeight: 700, lineHeight: 32, textCase: 'UPPER' } as const
  const grid = { pattern: 'COLUMNS', count: 12, gutterSize: 16, visible: true } as const

  test.each([
    ['fill', 'fillStyleId', layer('RECTANGLE', { fills: [RED] }), { fills: [RED] }],
    ['text', 'textStyleId', layer('TEXT', { fontFamily: 'Inter', ...type }), type],
    ['effect', 'effectStyleId', layer('RECTANGLE', { effects: [SHADOW] }), { effects: [SHADOW] }],
    ['grid', 'gridStyleId', layer('FRAME', { layoutGrids: [grid] }), { layoutGrids: [grid] }]
  ] as const)('of %s gives a layer its look and its reference', (kind, reference, style, look) => {
    const s = setStage({ style, target: layer(kind === 'text' ? 'TEXT' : 'RECTANGLE') })
    const patch = sharedStylePatch(kind, s.layer('target'), '1:20', s.layer('style'))
    expect(patch).toMatchObject({ [reference]: '1:20', ...look })
    expect(sharedStyleDetachPatch(kind)).toEqual({ [reference]: null })
  })

  test('let go is no longer read from the .fig record; the rest of the record is', () => {
    const s = setStage({
      box: layer('RECTANGLE', { fillStyleId: '1:20', effectStyleId: '1:22' })
    })
    const { graph } = s.editor
    const kept = {
      styleIdForEffect: { guid: { sessionID: 1, localID: 22 } },
      description: 'A box'
    }
    const rawNodeFields = { ...kept, styleIdForFill: { guid: { sessionID: 1, localID: 20 } } }
    const { source } = s.layer('box')
    graph.setNodeFieldsRaw(s.id('box'), {
      source: { ...source, fig: { ...source.fig, rawNodeFields } }
    })
    graph.updateNode(s.id('box'), { fillStyleId: null })
    expect(effectiveFigmaRawNodeFields(s.layer('box'))).toEqual(kept)
    expect(s.layer('box').source.fig.rawNodeFields).toEqual(rawNodeFields)
  })

  const styledBox = { fills: [RED], fillStyleId: '1:20', effectStyleId: '1:22' }
  test.each<[string, Sketch, Partial<SceneNode>, Partial<SceneNode>]>([
    ['fill', layer('RECTANGLE', styledBox), { fills: [BLUE] }, { fillStyleId: null }],
    [
      'text',
      layer('TEXT', { fontSize: 16, textStyleId: '1:21' }),
      { fontSize: 24 },
      { textStyleId: null }
    ]
  ])('of %s is let go by a change to what it sets, until undone', (_, sketch, change, letGo) => {
    const s = setStage({ layer: sketch })
    const before = sketch[2] ?? {}
    s.editor.updateNodeWithUndo(s.id('layer'), change, 'Change')
    expect(s.layer('layer')).toMatchObject({ ...before, ...change, ...letGo })
    s.editor.undoAction()
    expect(s.layer('layer')).toMatchObject(before)
  })
})
