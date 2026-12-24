import { expect, test } from 'bun:test'

import { matrix } from '#fig-tests/helpers/records'
import { effectiveFigmaRawNodeFields, effectiveFigmaSourcePayload } from '#fig/source-metadata'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

type Saved = Partial<SceneNode['source']['fig']>

// A layer keeps the record it had in the file. What has been edited since no longer counts there,
// but the record itself is left as it was.
function edited(type: SceneNode['type'], saved: Saved, edit: Partial<SceneNode>): SceneNode {
  const graph = new SceneGraph()
  const { id } = graph.createNode(type, graph.getPages()[0].id)
  graph.editNodeRaw(id, (draft) => {
    const source = structuredClone(draft.source)
    draft.source = { ...source, fig: { ...source.fig, ...saved } }
  })
  graph.updateNode(id, edit)
  const node = graph.getNode(id)
  if (!node) throw new Error('The layer is gone')
  expect(node.source.fig).toMatchObject(saved)
  return node
}

test('fields of the record that other edits do not touch still count', () => {
  const kept = {
    effects: [{ type: 'NOISE' }],
    prototypeInteractions: [{ trigger: 'ON_CLICK' }]
  }
  const rawNodeFields = { ...kept, fillPaints: [{ type: 'SOLID' }] }
  const node = edited('RECTANGLE', { rawNodeFields }, { fills: [] })
  expect(effectiveFigmaRawNodeFields(node)).toEqual(kept)
})

test('a text set another way has none of its saved layout, nor a blend mode its saved name', () => {
  const rawNodeFields = {
    blendMode: 'NORMAL',
    textAlignHorizontal: 'CENTER',
    textAlignVertical: 'CENTER',
    derivedTextData: { layoutSize: { x: 24, y: 24 } }
  }
  const edit = {
    blendMode: 'MULTIPLY',
    textAlignHorizontal: 'LEFT',
    textAlignVertical: 'TOP'
  } as const
  expect(effectiveFigmaRawNodeFields(edited('VECTOR', { rawNodeFields }, edit))).toEqual({})
})

test('a layer moved and resized has neither its saved size nor its saved place', () => {
  const saved = { rawSize: { x: 100, y: 100 }, rawTransform: matrix(4, 8) }
  const node = edited('RECTANGLE', saved, { x: 20, width: 200 })
  expect(effectiveFigmaSourcePayload(node)).toMatchObject({ rawSize: null, rawTransform: null })
})
